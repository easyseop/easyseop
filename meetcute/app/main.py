import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path as _Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from sqlmodel import Session, select
from sqlalchemy.orm import defer
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware

from .auth import require_admin, require_admin_light
from .bot import bot_poll_loop
from .config import AUTH_ENABLED, BASE_DIR, PUBLIC_MODE, SECRET_IS_DEFAULT, SECRET_KEY, UPLOAD_DIR
from .reminders import reminder_loop
from .url_watcher import url_watcher_loop
from .database import get_session, init_db
from .models import Encounter, EncounterOutcome, Gender, Person, User
from .routers import activity, auth, blacklist, chat, compatibility, encounters, manual, persons, requests as requests_router, settings as settings_router, stats as stats_router, users
from .services.activity import activity_for_persons
from .services.status import (
    PersonStatus,
    grouped_encounters_for_persons,
    status_badge_class,
    status_label,
    statuses_for_persons,
)
from .services.visibility import allowed_set_for_user, can_see_person
from .templating import templates

logger = logging.getLogger("meetcute")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if SECRET_IS_DEFAULT:
        logger.warning(
            "MEETCUTE_SECRET 환경변수가 설정되지 않았습니다 (개발용 기본키 사용 중). "
            "운영 시 반드시 강한 임의값으로 지정하세요."
        )
    # 서버 시작 알림 (콜드 부팅 시 1회. 30분 cooldown 으로 hot reload 도배 방지).
    # 텔레그램 API 호출이라 별도 thread 로 (uvicorn 시작 안 막게).
    try:
        from .startup_notice import send_startup_notification
        asyncio.create_task(asyncio.to_thread(send_startup_notification))
    except Exception as e:
        logger.warning(f"startup notice failed to schedule: {e}")
    reminder_task = asyncio.create_task(reminder_loop())
    bot_task = asyncio.create_task(bot_poll_loop())
    url_task = asyncio.create_task(url_watcher_loop())
    from .disk_watch import disk_watch_loop
    disk_task = asyncio.create_task(disk_watch_loop())
    try:
        yield
    finally:
        for t in (reminder_task, bot_task, url_task, disk_task):
            t.cancel()
            try:
                await t
            except asyncio.CancelledError:
                pass


app = FastAPI(title="meetcute", lifespan=lifespan)
app.add_middleware(
    SessionMiddleware,
    secret_key=SECRET_KEY,
    same_site="lax",
    https_only=PUBLIC_MODE,  # 외부 노출 시 자동 HTTPS-only 쿠키
    max_age=60 * 60 * 24 * 14,  # 2주
)
# 응답 gzip 압축 (1KB 이상). Tailwind class 가 매우 반복적이라 HTML 페이지가
# 보통 5~10배 줄어듦 — 탭 이동 시 HTML 전송 시간이 가장 큰 병목이었음.
app.add_middleware(GZipMiddleware, minimum_size=1000)


def _server_diagnostics() -> str:
    """DB 쓰기 실패 원인 추적용 — 디스크/권한/열린 파일 수. 실패해도 조용히."""
    import os
    import shutil
    from .config import DATA_DIR

    lines: list[str] = []

    def _try(label, fn):
        try:
            lines.append(f"{label}: {fn()}")
        except Exception as e:  # noqa: BLE001
            lines.append(f"{label}: 확인 실패 ({e})")

    def _disk():
        u = shutil.disk_usage(DATA_DIR)
        return f"남은 공간 {u.free / 1024**3:.2f} GB / 전체 {u.total / 1024**3:.0f} GB"

    def _dir_w():
        return "OK" if os.access(DATA_DIR, os.W_OK) else "❌ 쓰기 불가"

    db = DATA_DIR / "meetcute.db"

    def _db_w():
        if not db.exists():
            return "파일 없음"
        st = db.stat()
        mine = "본인 소유" if st.st_uid == os.getuid() else f"❌ 다른 소유자(uid={st.st_uid})"
        w = "쓰기 OK" if os.access(db, os.W_OK) else "❌ 쓰기 불가"
        return f"{w}, {mine}, {st.st_size / 1024**2:.1f} MB"

    def _side():
        names = [p.name for p in DATA_DIR.iterdir() if p.name.startswith("meetcute.db")]
        return ", ".join(sorted(names)) or "-"

    def _fds():
        import resource
        soft, _hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        fd_dir = "/dev/fd" if os.path.isdir("/dev/fd") else f"/proc/{os.getpid()}/fd"
        return f"{len(os.listdir(fd_dir))} 개 (한도 {soft})"

    def _probe():
        t = DATA_DIR / ".write_probe"
        t.write_text("ok")
        t.unlink()
        return "OK"

    _try("디스크", _disk)
    _try("data 폴더", _dir_w)
    _try("DB 파일", _db_w)
    _try("DB 관련 파일", _side)
    _try("data 폴더에 새 파일 만들기", _probe)
    _try("열린 파일 수", _fds)
    return "\n".join(lines)


_ERROR_ALERT_LAST: dict[str, float] = {}
_ERROR_ALERT_COOLDOWN = 600  # 같은 (주소, 에러종류) 텔레그램 알림은 10분에 1번


def _safe_error_summary(exc: Exception) -> str:
    """SQL 파라미터(이메일·비번 해시 등)는 빼고 에러 요약만."""
    orig = getattr(exc, "orig", None)
    if orig is not None:
        out = f"{type(orig).__name__}: {orig}"
        stmt = str(getattr(exc, "statement", "") or "")
        if stmt:
            out += f" [SQL: {stmt[:150]}]"
    else:
        out = f"{type(exc).__name__}: {exc}"
    return out[:500]


def _alert_owners_of_error(path: str, who: str, summary: str, diag: str) -> None:
    """누가 어디서 500 을 만나든 책임자에게 텔레그램. 실패는 조용히."""
    import html as _html
    import time

    key = f"{path}|{summary[:80]}"
    now = time.time()
    if now - _ERROR_ALERT_LAST.get(key, 0) < _ERROR_ALERT_COOLDOWN:
        return
    _ERROR_ALERT_LAST[key] = now
    try:
        from .database import engine
        from .notifications import send_telegram, telegram_enabled
        if not telegram_enabled():
            return
        with Session(engine) as s:
            chats = [
                u.telegram_chat_id for u in s.exec(
                    select(User).where(User.is_owner == True)  # noqa: E712
                ).all() if u.telegram_chat_id
            ]
        msg = (
            "⚠️ <b>서버 에러 발생</b>\n\n"
            f"<b>주소:</b> {_html.escape(path)}\n"
            f"<b>사용자:</b> {_html.escape(who)}\n"
            f"<b>에러:</b> {_html.escape(summary)}\n\n"
            f"<b>🩺 서버 상태</b>\n{_html.escape(diag)}"
        )
        for c in chats:
            send_telegram(c, msg)
    except Exception:  # noqa: BLE001
        pass


@app.exception_handler(Exception)
async def _owner_error_page(request: Request, exc: Exception):
    """500 에러 처리.

    - 책임자: 화면에 에러 원인 + 서버 상태 (터미널 없이 캡처로 원인 파악)
    - 그 외: '일시적인 오류' 안내 화면 (원인 정보 없음)
    - 누가 겪든 책임자에게 텔레그램 알림 (10분 쿨다운) — 가입 실패 등 놓치지 않게
    - hx-boost 요청은 htmx 가 500 을 화면에 안 그려서 '버튼이 안 먹는' 것처럼 보임
      → 200 + HX-Retarget 으로 본문을 교체해 에러 화면을 보여줌
    (예외는 이 핸들러 후에도 다시 올라가서 서버 로그에도 그대로 찍힘)
    """
    import asyncio as _asyncio
    import html as _html
    import traceback as _tb

    # DB 를 쓰지 않음 — 연결 풀 고갈 같은 DB 장애 중에도 바로 응답하도록.
    # 세션 쿠키의 권한 플래그는 페이지 요청마다 get_current_user 가 최신화함.
    sess = request.scope.get("session") or {}
    uid = sess.get("user_id")
    is_owner = (not AUTH_ENABLED) or bool(uid and sess.get("is_owner"))
    if not uid:
        who = "비로그인"
    else:
        role = "책임자" if sess.get("is_owner") else ("마담뚜" if sess.get("is_admin") else "미승인")
        who = f"#{uid} ({role})"  # 이메일 등 개인정보는 알림에 안 실음

    summary = _safe_error_summary(exc)
    try:
        diag = _server_diagnostics()
    except Exception as e:  # noqa: BLE001
        diag = f"확인 실패 ({e})"
    try:
        _asyncio.get_running_loop().run_in_executor(
            None, _alert_owners_of_error, request.url.path, who, summary, diag
        )
    except Exception:  # noqa: BLE001
        pass

    box = "font-family:-apple-system,sans-serif;max-width:640px;margin:16px auto;padding:0 16px;color:#111"
    if is_owner:
        tb_text = "".join(_tb.format_exception(type(exc), exc, exc.__traceback__))
        # 길면 앞(Traceback 시작)과 뒤(실제 에러 지점)만 남김
        tb_show = tb_text if len(tb_text) <= 7000 else (
            tb_text[:1500] + "\n... (중간 생략) ...\n" + tb_text[-5000:]
        )
        inner = f"""<div style="{box}">
<h1 style="font-size:18px">⚠️ 서버 에러 (책임자에게만 보이는 화면)</h1>
<p style="font-size:14px">이 화면을 <b>캡처해서</b> 개발 담당에게 보내 주세요.</p>
<p style="font-size:13px;color:#555">주소: {_html.escape(request.url.path)}</p>
<div style="background:#fff1f2;border:1px solid #fecdd3;border-radius:8px;padding:10px;font-size:14px;word-break:break-all">
<b>{_html.escape(summary)}</b></div>
<h2 style="font-size:15px;margin-top:14px">🩺 서버 상태</h2>
<pre style="font-size:12px;white-space:pre-wrap;word-break:break-all;background:#eff6ff;padding:10px;border-radius:8px">{_html.escape(diag)}</pre>
<pre style="font-size:11px;white-space:pre-wrap;word-break:break-all;background:#f5f5f5;padding:10px;border-radius:8px">{_html.escape(tb_show)}</pre>
<p><a href="/">← 홈으로</a></p></div>"""
    else:
        inner = f"""<div style="{box};text-align:center">
<h1 style="font-size:18px;margin-top:40px">😥 일시적인 오류가 발생했어요</h1>
<p style="font-size:14px;color:#555">잠시 후 다시 시도해 주세요.<br>관리자에게 자동으로 알림이 전달됐어요.</p>
<p style="margin-top:20px"><a href="javascript:history.back()" style="color:#db2777">← 이전 화면으로</a></p></div>"""

    if request.headers.get("HX-Request"):
        return HTMLResponse(inner, status_code=200, headers={
            "HX-Retarget": "body", "HX-Reswap": "innerHTML", "HX-Push-Url": "false",
        })
    page = f"""<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>오류 · meetcute</title></head><body style="margin:0;background:#fff">{inner}</body></html>"""
    return HTMLResponse(page, status_code=500)


_STATIC_DIR = _Path(__file__).resolve().parent / "static"
if _STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(_STATIC_DIR)), name="static")


_UPLOAD_ROOT = UPLOAD_DIR.resolve()


@app.get("/uploads/{rest:path}")
def serve_upload(rest: str, _=Depends(require_admin_light)):
    """업로드된 사진은 로그인된 마담뚜만 접근 가능 (URL 추측 + 유출 방어).
    AUTH=off 모드면 require_admin 이 LOCAL_ADMIN 으로 통과시킴.
    Cache-Control 헤더로 브라우저 캐시 — 같은 사진 재요청 시 즉시.

    옛 사진 호환: '_thumb' 가 붙은 경로인데 파일이 없으면 원본으로 폴백.
    썸네일 기능 도입 전에 업로드된 사진은 _thumb 파일이 없음."""
    # path traversal 방어
    target = (UPLOAD_DIR / rest).resolve()
    try:
        target.relative_to(_UPLOAD_ROOT)
    except ValueError:
        raise HTTPException(404)
    if not target.is_file():
        # _thumb 가 없으면 원본 시도 (옛 사진 호환)
        from pathlib import PurePosixPath
        p = PurePosixPath(rest)
        if p.stem.endswith("_thumb"):
            fallback = str(p.with_name(p.stem[:-len("_thumb")] + p.suffix))
            target = (UPLOAD_DIR / fallback).resolve()
            try:
                target.relative_to(_UPLOAD_ROOT)
            except ValueError:
                raise HTTPException(404)
            if not target.is_file():
                raise HTTPException(404)
        else:
            raise HTTPException(404)
    return FileResponse(
        target,
        headers={
            # private = CDN 등 공유 캐시 차단, 브라우저만 캐시
            # immutable = 파일명이 uuid 라 절대 안 바뀜 → 새로고침해도 재요청 안 함
            "Cache-Control": "private, max-age=86400, immutable",
        },
    )

# 인증 / 매뉴얼은 누구나 접근 가능
app.include_router(auth.router)
app.include_router(manual.router)

# 나머지는 관리자 전용
admin_dep = [Depends(require_admin)]
app.include_router(persons.router, dependencies=admin_dep)
app.include_router(encounters.router, dependencies=admin_dep)
app.include_router(compatibility.router, dependencies=admin_dep)
app.include_router(blacklist.router, dependencies=admin_dep)
app.include_router(requests_router.router)  # 내부에서 require_admin 직접 사용
app.include_router(chat.router)  # 마담뚜 임시 대화방. 내부에서 require_admin 직접 사용
app.include_router(stats_router.router)  # 통계 페이지. 내부에서 require_admin 직접 사용
app.include_router(settings_router.router)  # 내부에서 require_login 직접 사용
app.include_router(users.router)  # 라우터 내부에서 require_admin 직접 의존
app.include_router(activity.router)  # 책임자 전용. 라우터 내부에서 require_owner


@app.get("/", response_class=HTMLResponse)
def index(
    request: Request,
    current_user: User = Depends(require_admin),
    session: Session = Depends(get_session),
):
    # 대시보드는 ideal_type/notes 안 씀 → defer 로 복호화 비용 절감
    all_persons = session.exec(
        select(Person).options(defer(Person.ideal_type), defer(Person.notes))
    ).all()
    # 비공개(RESTRICTED) 매물은 권한 없는 마담뚜에게 신규/잠자는 리스트와
    # 만남 카드에서 가려진다. 카운트는 시스템 전체 기준 유지.
    allowed_visible = allowed_set_for_user(session, current_user)
    visible_person_ids = {
        p.id for p in all_persons
        if can_see_person(p, current_user, allowed_set=allowed_visible)
    }
    # Encounter 한 번만 가져와서 status/activity 양쪽에 재사용
    grouped = grouped_encounters_for_persons(session, all_persons)
    statuses = statuses_for_persons(session, all_persons, grouped=grouped)
    activities = activity_for_persons(session, all_persons, grouped=grouped)

    by_gender = {g: 0 for g in Gender}
    by_status = {s: 0 for s in PersonStatus}
    for p in all_persons:
        by_gender[p.gender] += 1
        s = statuses.get(p.id)
        if s:
            by_status[s] += 1

    # "🆕 신규 매물": 등록 7일 이내. 신규 풀에 있는 동안은 "오래 잠자는" 에서 제외.
    # "😴 오래 잠자는 매물": AVAILABLE + 7일+ 등록 + 30일+ 미활동(또는 한 번도 만남 X).
    from datetime import datetime as _dt, timedelta as _td

    dormant_threshold = 30
    new_threshold_days = 7
    now = _dt.utcnow()

    new_persons: list = []
    dormant_candidates: list = []
    for p in all_persons:
        # 비공개 매물은 권한 없는 마담뚜 화면에 안 띄움 (사진/public_id 보호)
        if p.id not in visible_person_ids:
            continue
        age_days = (now - p.created_at).days
        s = statuses.get(p.id)
        a = activities.get(p.id)
        if age_days < new_threshold_days:
            new_persons.append((p, a))
            continue  # 신규 풀에 있으면 잠자는 풀 제외
        if s != PersonStatus.AVAILABLE or a is None:
            continue
        if a.never_met or (a.days_dormant or 0) >= dormant_threshold:
            dormant_candidates.append((p, a))

    # 신규는 최신순 (가장 최근 등록이 위)
    new_persons.sort(key=lambda x: x[0].created_at, reverse=True)
    new_persons = new_persons[:6]

    def _dormant_key(item):
        p, a = item
        if a.never_met:
            return (10**9, (now - p.created_at).days)
        return (a.days_dormant or 0, 0)
    dormant_candidates.sort(key=_dormant_key, reverse=True)
    dormant_persons = dormant_candidates[:6]

    active_encs = session.exec(
        select(Encounter)
        .where(
            (Encounter.outcome == EncounterOutcome.PENDING)
            | (Encounter.outcome == EncounterOutcome.CONTINUING)
        )
        .order_by(Encounter.met_on.desc())
        .limit(10)
    ).all()

    recent_encs = session.exec(
        select(Encounter)
        .order_by(Encounter.met_on.desc(), Encounter.id.desc())
        .limit(8)
    ).all()

    person_map = {p.id: p for p in all_persons}
    # 진행중/최근 만남 카드에서 RESTRICTED 매물 마스킹용
    visible = {pid: (pid in visible_person_ids) for pid in person_map}

    from .routers.encounters import OUTCOME_BADGE, OUTCOME_LABEL

    return templates.TemplateResponse(
        request,
        "index.html",
        {
            "stats": {
                "total": len(all_persons),
                "male": by_gender[Gender.M],
                "female": by_gender[Gender.F],
                "other": by_gender[Gender.OTHER],
                "available": by_status[PersonStatus.AVAILABLE],
                "in_progress": by_status[PersonStatus.IN_PROGRESS],
                "matched": by_status[PersonStatus.MATCHED],
            },
            "active_encs": active_encs,
            "recent_encs": recent_encs,
            "person_map": person_map,
            "visible": visible,
            "new_persons": new_persons,
            "new_threshold_days": new_threshold_days,
            "dormant_persons": dormant_persons,
            "dormant_threshold": dormant_threshold,
            "current_user": current_user,
            "status_label": status_label,
            "status_badge_class": status_badge_class,
            "OUTCOME_LABEL": OUTCOME_LABEL,
            "OUTCOME_BADGE": OUTCOME_BADGE,
        },
    )
