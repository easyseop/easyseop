import logging
import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, Request, UploadFile, File
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlmodel import Session, select
from sqlalchemy.orm import defer

from ..auth import get_current_user
from ..config import AUTH_ENABLED, UPLOAD_DIR
from ..database import get_session, next_public_id
from ..person_events import notify_new_person, notify_person_audience
from ..models import (
    Encounter,
    Gender,
    IntroRequestStatus,
    IntroductionRequest,
    Person,
    PersonAllowedAdmin,
    PersonVisibility,
    Photo,
    User,
)
from ..services.activity import (
    ActivityStats,
    activity_for_person,
    activity_for_persons,
)
from ..services.activity_log import log_activity
from ..services.revisions import (
    diff_against,
    diff_between,
    record_revision,
    revisions_for_person,
)
from ..services.status import (
    PersonStatus,
    effective_status,
    encounters_for_person,
    grouped_encounters_for_persons,
    status_badge_class,
    status_label,
    statuses_for_persons,
)
from ..templating import templates

router = APIRouter(prefix="/persons", tags=["persons"])

ALLOWED_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic"}
MAX_PHOTOS = 5
# 원본은 라이트박스 (확대/디테일) 용. 카드 그리드는 더 작은 썸네일 사용.
PHOTO_MAX_DIM = 1600   # 원본
PHOTO_THUMB_DIM = 500  # 카드용 — 모바일 retina (~400px display × 1.25x). 800 → 500 로 줄여서 추가 압축
PHOTO_JPEG_QUALITY = 85       # 원본
PHOTO_THUMB_QUALITY = 75      # 썸네일은 한 단계 더 압축 — 카드 크기에선 시각적 차이 미미
PHOTO_WEBP_QUALITY = 85


def _thumb_path(filename: str) -> str:
    """원본 파일명 → 썸네일 파일명. '12/abc.jpg' → '12/abc_thumb.jpg'."""
    from pathlib import PurePosixPath
    p = PurePosixPath(filename)
    return str(p.with_name(p.stem + "_thumb" + p.suffix))


def _save_photo(person_id: int, upload: UploadFile) -> str:
    """사진 저장. EXIF orientation 자동 보정 + 원본(1600px) + 썸네일(800px) 둘 다 생성.
    HEIC 는 PIL 기본 미지원 → 원본 복사 (썸네일 없음)."""
    from PIL import Image, ImageOps

    ext = Path(upload.filename or "").suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, f"Unsupported file type: {ext}")
    person_dir = UPLOAD_DIR / str(person_id)
    person_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    dest = person_dir / name

    if ext == ".heic":
        with dest.open("wb") as f:
            shutil.copyfileobj(upload.file, f)
        return f"{person_id}/{name}"

    # progressive 만 켜고 optimize 는 끔 — 측정상 동일 사이즈에 시간만 더 듦.
    full_kwargs: dict = {}
    thumb_kwargs: dict = {}
    if ext in (".jpg", ".jpeg"):
        full_kwargs = {"quality": PHOTO_JPEG_QUALITY, "progressive": True}
        thumb_kwargs = {"quality": PHOTO_THUMB_QUALITY, "progressive": True}
    elif ext == ".webp":
        full_kwargs = {"quality": PHOTO_WEBP_QUALITY, "method": 4}  # method 6 은 느리고 사이즈 차이 미미
        thumb_kwargs = {"quality": PHOTO_THUMB_QUALITY, "method": 4}
    elif ext == ".png":
        full_kwargs = {"optimize": True}
        thumb_kwargs = {"optimize": True}

    try:
        img = Image.open(upload.file)
        # JPEG draft: decoder 단계에서 미리 ~1/2 사이즈로 → 4000px 입력에서 큰 절감.
        # 다른 포맷에선 noop.
        if ext in (".jpg", ".jpeg"):
            img.draft("RGB", (PHOTO_MAX_DIM, PHOTO_MAX_DIM))
        img = ImageOps.exif_transpose(img)
        # JPEG 는 RGBA 지원 X — 변환
        if ext in (".jpg", ".jpeg") and img.mode in ("RGBA", "P"):
            img = img.convert("RGB")

        # 원본 (1600px) — in-place thumbnail (copy 생략).
        # 큰 → 작은 한 방향이라 원본 보존 필요 X.
        img.thumbnail((PHOTO_MAX_DIM, PHOTO_MAX_DIM), Image.LANCZOS)
        img.save(dest, **full_kwargs)

        # 썸네일 (500px) — 이미 1600px 된 img 를 또 줄임. 4000→500 직접보다 빠름.
        img.thumbnail((PHOTO_THUMB_DIM, PHOTO_THUMB_DIM), Image.LANCZOS)
        thumb_dest = person_dir / f"{Path(name).stem}_thumb{ext}"
        img.save(thumb_dest, **thumb_kwargs)
    except Exception:
        # 파싱 실패 시 원본 그대로 (썸네일 없음)
        upload.file.seek(0)
        with dest.open("wb") as f:
            shutil.copyfileobj(upload.file, f)
    return f"{person_id}/{name}"


@router.get("", response_class=HTMLResponse)
def list_persons(
    request: Request,
    gender: Optional[str] = None,    # "" 또는 None 또는 enum value
    q: Optional[str] = None,
    status: Optional[str] = None,    # 'AVAILABLE' | 'IN_PROGRESS' | 'MATCHED' | None
    activity: Optional[str] = None,  # 'never' | 'dormant' | 'active' | None
    owner: Optional[str] = None,     # 'mine' | 'unassigned' | 'user:<id>' | 'others' | None
    starred: Optional[str] = None,   # '1' = 별표만
    birth_from: Optional[str] = None,  # 2자리 출생연도 (더 이른 쪽, 부터)
    birth_to: Optional[str] = None,    # 2자리 출생연도 (더 늦은 쪽, 까지)
    height_from: Optional[str] = None,  # 키 cm 최소
    height_to: Optional[str] = None,    # 키 cm 최대
    sort: Optional[str] = None,      # 'recent_activity' | 'dormant' | 'created' (default)
    view: Optional[str] = None,      # 'list' | 'card' (default 'card')
    session: Session = Depends(get_session),
):
    current_user = get_current_user(request, session)

    # gender 빈 문자열은 무시 (enum 검증 우회)
    gender_enum: Optional[Gender] = None
    if gender:
        try:
            gender_enum = Gender(gender)
        except ValueError:
            gender_enum = None

    # 목록 view 에선 ideal_type / notes (둘 다 암호화·긴 텍스트) 안 보여줌 → defer 로
    # SELECT 에서 빼서 row 당 복호화 비용 절감
    stmt = select(Person).options(defer(Person.ideal_type), defer(Person.notes))
    if gender_enum:
        stmt = stmt.where(Person.gender == gender_enum)
    if starred == "1":
        stmt = stmt.where(Person.is_starred == True)  # noqa: E712
    # q(검색)는 파이썬에서 부분일치. public_id 는 평문이지만 대소문자·하이픈·앞자리0
    # 무시하고 유연하게 (m-051 / M-051 / 051 / 51 모두 매치). alias 는 암호화 저장이라
    # DB LIKE 불가 → 여기서 복호화된 값으로 비교.
    persons = session.exec(stmt).all()

    # q(검색) 부분일치 — public_id/alias. 대소문자 무관 + 숫자만으로도 매칭.
    if q and q.strip():
        import re as _re
        qn = q.strip().lower()
        qdigits = _re.sub(r"\D", "", qn)

        def _q_match(p: Person) -> bool:
            pid = (p.public_id or "").lower()
            if qn in pid:
                return True
            # 숫자만 입력 시: public_id 숫자부분에 부분일치 (051, 51 → M-051)
            if qdigits and qdigits in _re.sub(r"\D", "", pid):
                return True
            if p.alias and qn in p.alias.lower():
                return True
            return False

        persons = [p for p in persons if _q_match(p)]

    # 공개범위 필터: 책임자가 아니라면 RESTRICTED 매물 중 허락 안 된 것 제외
    if AUTH_ENABLED and current_user and current_user.id and not current_user.is_owner:
        allowed_set = _allowed_person_ids_for_user(session, current_user.id)
        persons = [p for p in persons if _can_see_person(p, current_user, allowed_set)]

    # '넘어온 매물' 필터 선택지 — 필터 적용 전(보이는 매물 기준)에 모음
    # 양도 정보는 책임자 전용 (다른 마담뚜에겐 필터·배지 모두 숨김)
    is_owner_view = bool(AUTH_ENABLED and current_user and current_user.is_owner)
    transferred_sources = (
        sorted({p.transferred_from for p in persons if p.transferred_from})
        if is_owner_view else []
    )

    # owner 필터 (AUTH=on 일 때만 의미)
    if AUTH_ENABLED and current_user and current_user.id:
        if owner in ("transferred",) or (owner or "").startswith("from:"):
            if not is_owner_view:
                owner = ""  # 책임자 아니면 무시
        if owner == "transferred":
            persons = [p for p in persons if p.transferred_from]
        elif owner and owner.startswith("from:"):
            src = owner.split(":", 1)[1]
            persons = [p for p in persons if p.transferred_from == src]
        elif owner == "mine":
            persons = [p for p in persons if p.owner_user_id == current_user.id]
        elif owner == "others":  # 하위 호환
            persons = [p for p in persons
                       if p.owner_user_id and p.owner_user_id != current_user.id]
        elif owner == "unassigned":
            persons = [p for p in persons if p.owner_user_id is None]
        elif owner and owner.startswith("user:"):
            try:
                target_uid = int(owner.split(":", 1)[1])
                persons = [p for p in persons if p.owner_user_id == target_uid]
            except ValueError:
                pass

    # 출생연도(나이) 범위 필터 — birth_year 는 암호화 저장이라 파이썬에서.
    # 2자리 → 실제 연도(1900+/2000+) 로 변환해 비교. 부터(더 이른) ~ 까지(더 늦은).
    def _parse_by(v: Optional[str]) -> Optional[int]:
        try:
            n = int(v)
        except (TypeError, ValueError):
            return None
        return n if 0 <= n <= 99 else None

    def _full_year(by: int) -> int:
        return 1900 + by if by >= 50 else 2000 + by

    by_from = _parse_by(birth_from)
    by_to = _parse_by(birth_to)
    if by_from is not None or by_to is not None:
        lo = _full_year(by_from) if by_from is not None else None
        hi = _full_year(by_to) if by_to is not None else None

        def _in_year_range(p: Person) -> bool:
            fy = _full_year(p.birth_year or 0)
            if lo is not None and fy < lo:
                return False
            if hi is not None and fy > hi:
                return False
            return True

        persons = [p for p in persons if _in_year_range(p)]

    # 키(cm) 범위 필터.
    def _parse_h(v: Optional[str]) -> Optional[int]:
        try:
            n = int(v)
        except (TypeError, ValueError):
            return None
        return n if 100 <= n <= 250 else None

    h_from = _parse_h(height_from)
    h_to = _parse_h(height_to)
    if h_from is not None or h_to is not None:
        def _in_height_range(p: Person) -> bool:
            h = p.height_cm or 0
            if h_from is not None and h < h_from:
                return False
            if h_to is not None and h > h_to:
                return False
            return True

        persons = [p for p in persons if _in_height_range(p)]

    # owner 정보 매핑 (목록 카드에 표시)
    owner_map: dict[int, User] = {}
    if AUTH_ENABLED:
        owner_ids = {p.owner_user_id for p in persons if p.owner_user_id}
        if owner_ids:
            rows = session.exec(select(User).where(User.id.in_(list(owner_ids)))).all()
            owner_map = {u.id: u for u in rows}

    # Encounter 한 번만 가져와서 status/activity 양쪽에 재사용 (이전엔 2회 쿼리 + notes 복호화 2회)
    grouped = grouped_encounters_for_persons(session, persons)
    statuses = statuses_for_persons(session, persons, grouped=grouped)
    stats = activity_for_persons(session, persons, grouped=grouped)

    # 상태 필터 (소개가능/진행중/매칭됨)
    if status in ("AVAILABLE", "IN_PROGRESS", "MATCHED"):
        persons = [p for p in persons if statuses.get(p.id) and statuses.get(p.id).value == status]

    if activity == "never":
        persons = [p for p in persons if stats[p.id].never_met]
    elif activity == "active":
        persons = [p for p in persons if stats[p.id].active > 0]
    elif activity == "dormant":
        # 30일 이상 미활동 + 매칭/진행 없음
        persons = [
            p for p in persons
            if (stats[p.id].never_met or (stats[p.id].days_dormant or 0) >= 30)
            and stats[p.id].active == 0 and stats[p.id].matched == 0
        ]

    if sort == "recent_activity":
        persons.sort(
            key=lambda p: stats[p.id].last_activity or __import__("datetime").date.min,
            reverse=True,
        )
    elif sort == "recent_update":
        # 최근 정보 수정순 (updated_at 최신)
        persons.sort(key=lambda p: p.updated_at or p.created_at, reverse=True)
    elif sort == "dormant":
        # 미활동 오래된 것이 위로 (never_met = 가장 위)
        def k(p):
            s = stats[p.id]
            if s.never_met:
                return (0, p.created_at)
            return (1, s.last_activity)
        persons.sort(key=k)
    elif sort == "views":
        persons.sort(key=lambda p: (p.view_count or 0, p.created_at), reverse=True)
    else:
        persons.sort(key=lambda p: p.created_at, reverse=True)

    # 필터 드롭다운에 보여줄 admin 목록 (AUTH=on 만)
    admin_list: list[User] = []
    if AUTH_ENABLED:
        admin_list = session.exec(
            select(User).where(User.is_admin == True).order_by(User.created_at)  # email 은 암호화돼 정렬키 못 씀  # noqa: E712
        ).all()

    return templates.TemplateResponse(
        request,
        "persons/list.html",
        {
            "persons": persons,
            "statuses": statuses,
            "stats": stats,
            "owner_map": owner_map,
            "current_user": current_user,
            "admin_list": admin_list,
            "transferred_sources": transferred_sources,
            "status_label": status_label,
            "status_badge_class": status_badge_class,
            "gender": gender or "",
            "q": q or "",
            "status": status or "",
            "activity": activity or "",
            "owner": owner or "",
            "starred": starred or "",
            "birth_from": birth_from or "",
            "birth_to": birth_to or "",
            "height_from": height_from or "",
            "height_to": height_to or "",
            "sort": sort or "",
            "view": view if view in ("card", "list") else "card",
        },
    )


def _admins(session: Session) -> list[User]:
    return session.exec(select(User).where(User.is_admin == True).order_by(User.email)).all()  # noqa: E712


def _allowed_person_ids_for_user(session: Session, user_id: int) -> set[int]:
    rows = session.exec(
        select(PersonAllowedAdmin.person_id).where(PersonAllowedAdmin.user_id == user_id)
    ).all()
    return set(rows)


def _can_see_person(
    person: Person,
    user: Optional[User],
    allowed_set: Optional[set[int]] = None,
    session: Optional[Session] = None,
) -> bool:
    """services/visibility.can_see_person 으로 위임. 기존 호출처 호환용 thin wrapper."""
    from ..services.visibility import can_see_person
    return can_see_person(person, user, allowed_set=allowed_set, session=session)


def _require_view(person: Person, request: Request, session: Session) -> None:
    user = get_current_user(request, session)
    if not _can_see_person(person, user, session=session):
        raise HTTPException(403, "이 매물을 볼 권한이 없습니다 (비공개 설정)")


def _can_edit_person(person: Person, user: Optional[User]) -> bool:
    """등록한 owner 만 수정 가능. 책임자(is_owner) 는 모든 매물 수정 가능.
    미지정 매물은 누구나 (담아가게). AUTH=off (로컬) 면 항상 허용."""
    if not AUTH_ENABLED:
        return True
    if not user or not user.id:
        return False
    if user.is_owner:
        return True  # 책임자는 무제한
    if person.owner_user_id is None:
        return True  # 미지정 매물은 어느 admin 이나 (담아가게)
    return person.owner_user_id == user.id


def _require_edit(person: Person, request: Request, session: Session) -> None:
    user = get_current_user(request, session)
    if not _can_edit_person(person, user):
        raise HTTPException(403, "이 매물은 등록한 마담뚜만 수정할 수 있습니다")


@router.get("/new", response_class=HTMLResponse)
def new_person_form(request: Request, session: Session = Depends(get_session)):
    current_user = get_current_user(request, session)
    return templates.TemplateResponse(
        request,
        "persons/form.html",
        {
            "person": None,
            "Gender": Gender,
            "admins": _admins(session) if AUTH_ENABLED else [],
            "current_user": current_user,
        },
    )


@router.post("")
async def create_person(
    request: Request,
    background_tasks: BackgroundTasks,
    gender: Gender = Form(...),
    birth_year: int = Form(...),  # 2자리 출생연도 (예: 99 = 1999년생)
    location: str = Form(...),
    workplace: str = Form(...),
    height_cm: int = Form(...),
    ideal_type: str = Form(""),
    notes: str = Form(""),
    alias: str = Form(""),
    owner_user_id: str = Form(""),  # 빈 문자열 = unassigned
    visibility: str = Form("PUBLIC"),
    allowed_admins: list[str] = Form(default=[]),
    photos: list[UploadFile] = File(default=[]),
    session: Session = Depends(get_session),
):
    public_id = next_public_id(session, gender)
    # 0-99 범위 강제
    birth_year = max(0, min(99, int(birth_year)))

    # owner 결정: 폼 select 에서 명시적으로 "— 미지정 —" (value="") 고르면 None 으로 저장.
    # 폼 기본값이 current_user 라 그냥 등록 누르면 current_user 가 들어옴.
    resolved_owner_id: Optional[int] = None
    if AUTH_ENABLED and owner_user_id.strip():
        try:
            resolved_owner_id = int(owner_user_id)
        except ValueError:
            resolved_owner_id = None

    # 공개 범위 — 등록 시점부터 설정 가능. owner 본인 또는 책임자만 RESTRICTED 지정.
    actor0 = get_current_user(request, session)
    resolved_vis = PersonVisibility.PUBLIC
    if AUTH_ENABLED:
        can_set_vis = bool(
            actor0 and (actor0.is_owner or resolved_owner_id == actor0.id)
        )
        if can_set_vis:
            try:
                resolved_vis = PersonVisibility(visibility)
            except ValueError:
                resolved_vis = PersonVisibility.PUBLIC

    person = Person(
        public_id=public_id,
        gender=gender,
        age=0,  # 레거시 — 사용 안 함
        birth_year=birth_year,
        location=location,
        workplace=workplace,
        height_cm=height_cm,
        ideal_type=ideal_type,
        notes=notes,
        alias=alias,
        owner_user_id=resolved_owner_id,
        visibility=resolved_vis,
    )
    session.add(person)
    session.commit()
    session.refresh(person)

    # RESTRICTED 면 허용 admin 목록 저장
    if AUTH_ENABLED and resolved_vis == PersonVisibility.RESTRICTED:
        for uid in allowed_admins:
            try:
                session.add(PersonAllowedAdmin(person_id=person.id, user_id=int(uid)))
            except (ValueError, TypeError):
                pass
        session.commit()

    for i, upload in enumerate(photos[:MAX_PHOTOS]):
        if not upload.filename:
            continue
        rel = _save_photo(person.id, upload)
        session.add(Photo(person_id=person.id, filename=rel, order=i))
    session.commit()

    # 새 매물 등록 알림 — 공개 범위 안의 다른 마담뚜 들에게 (등록자 제외)
    actor = get_current_user(request, session)
    log_activity(
        session, actor, "person.create",
        target_type="person", target_id=person.id,
        summary=f"{person.public_id} ({person.gender.label} {person.year_label}) 등록",
    )
    session.commit()
    background_tasks.add_task(
        notify_new_person, person.id, actor.id if actor and actor.id else None
    )

    return RedirectResponse(f"/persons/{person.id}", status_code=303)


@router.get("/{person_id}", response_class=HTMLResponse)
def person_detail(
    person_id: int, request: Request, session: Session = Depends(get_session)
):
    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_view(person, request, session)

    current_user = get_current_user(request, session)
    # 조회수 — owner 본인/미로그인 제외한 다른 마담뚜의 열람만 카운트 (관심도 지표).
    # updated_at 은 안 건드림 → 방치 리마인더에 영향 X.
    if (AUTH_ENABLED and current_user and current_user.id
            and person.owner_user_id != current_user.id):
        # 조회수는 부가 기능 — 저장 실패(DB 잠김/디스크 문제 등)해도 상세는 보여줌
        try:
            person.view_count = (person.view_count or 0) + 1
            session.add(person)
            session.commit()
            session.refresh(person)
        except Exception as e:  # noqa: BLE001
            session.rollback()
            logging.getLogger("meetcute").warning(f"view_count 저장 실패 (person={person_id}): {e}")

    photos = sorted(person.photos, key=lambda p: p.order)
    encs = encounters_for_person(session, person.id)
    status = effective_status(person, encs)
    activity = activity_for_person(session, person.id)
    revisions = revisions_for_person(session, person.id)

    owner = session.get(User, person.owner_user_id) if person.owner_user_id else None
    is_my_person = bool(
        AUTH_ENABLED and current_user and current_user.id
        and person.owner_user_id == current_user.id
    )
    # "내 매물 → 다른 마담뚜 소유의 매물에 소개 요청 보내기" CTA 노출 조건
    can_send_intro_request = bool(
        AUTH_ENABLED and current_user and current_user.id
        and person.owner_user_id
        and person.owner_user_id != current_user.id
    )
    can_edit = _can_edit_person(person, current_user)

    # Revision diff 계산: 최신 revision은 현재 person과 비교,
    # 이전 것들은 그 다음 revision과 비교 (revisions는 desc 정렬)
    revision_diffs: list[tuple] = []
    for i, rev in enumerate(revisions):
        if i == 0:
            diff = diff_against(rev.snapshot_json, person)
        else:
            diff = diff_between(rev.snapshot_json, revisions[i - 1].snapshot_json)
        revision_diffs.append((rev, diff))

    # 상대방 매물 정보 매핑 (삭제된 경우 None) + 비공개 매물 가림 처리
    other_ids = {
        (e.person_b_id if e.person_a_id == person.id else e.person_a_id)
        for e in encs
    }
    other_ids.discard(None)
    others = {}
    others_visible: dict[int, bool] = {}
    if other_ids:
        rows = session.exec(select(Person).where(Person.id.in_(list(other_ids)))).all()
        others = {p.id: p for p in rows}
        # 상대 매물별 가시성 — RESTRICTED 인데 권한 없으면 카드 마스킹용
        from ..services.visibility import allowed_set_for_user, can_see_person
        allowed = allowed_set_for_user(session, current_user)
        others_visible = {
            pid: can_see_person(p, current_user, allowed_set=allowed)
            for pid, p in others.items()
        }
    from .encounters import OUTCOME_LABEL, OUTCOME_BADGE  # 순환 import 회피
    return templates.TemplateResponse(
        request,
        "persons/detail.html",
        {
            "person": person,
            "photos": photos,
            "encounters": encs,
            "others": others,
            "others_visible": others_visible,
            "status": status,
            "activity": activity,
            "revision_diffs": revision_diffs,
            "owner": owner,
            "current_user": current_user,
            "is_my_person": is_my_person,
            "can_send_intro_request": can_send_intro_request,
            "can_edit": can_edit,
            "status_label": status_label,
            "status_badge_class": status_badge_class,
            "OUTCOME_LABEL": OUTCOME_LABEL,
            "OUTCOME_BADGE": OUTCOME_BADGE,
        },
    )


@router.get("/{person_id}/edit", response_class=HTMLResponse)
def edit_person_form(
    person_id: int, request: Request, session: Session = Depends(get_session)
):
    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_edit(person, request, session)
    current_user = get_current_user(request, session)

    # 현재 허용된 admin id 집합 (visibility 폼 채울 용)
    allowed_admin_ids: set[int] = set()
    if AUTH_ENABLED:
        rows = session.exec(
            select(PersonAllowedAdmin.user_id).where(PersonAllowedAdmin.person_id == person.id)
        ).all()
        allowed_admin_ids = set(rows)

    return templates.TemplateResponse(
        request,
        "persons/form.html",
        {
            "person": person,
            "Gender": Gender,
            "PersonVisibility": PersonVisibility,
            "admins": _admins(session) if AUTH_ENABLED else [],
            "allowed_admin_ids": allowed_admin_ids,
            "current_user": current_user,
        },
    )


@router.post("/{person_id}")
async def update_person(
    request: Request,
    person_id: int,
    background_tasks: BackgroundTasks,
    birth_year: int = Form(...),
    location: str = Form(...),
    workplace: str = Form(...),
    height_cm: int = Form(...),
    ideal_type: str = Form(""),
    notes: str = Form(""),
    alias: str = Form(""),
    owner_user_id: str = Form(""),
    visibility: str = Form("PUBLIC"),
    allowed_admins: list[int] = Form(default=[]),
    photos: list[UploadFile] = File(default=[]),
    session: Session = Depends(get_session),
):
    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_edit(person, request, session)
    birth_year = max(0, min(99, int(birth_year)))

    # 변경이 있을 때만 revision 기록 (사진만 추가하는 경우는 스킵)
    text_changed = (
        person.birth_year != birth_year
        or person.location != location
        or person.workplace != workplace
        or person.height_cm != height_cm
        or person.ideal_type != ideal_type
        or person.notes != notes
        or person.alias != alias
    )
    actor = get_current_user(request, session)
    _notify_audience_change = False  # 공개 대상 확대 감지 플래그
    if text_changed:
        record_revision(session, person, actor)
        log_activity(
            session, actor, "person.update",
            target_type="person", target_id=person.id,
            summary=f"{person.public_id} 정보 수정",
        )

    person.birth_year = birth_year
    person.location = location
    person.workplace = workplace
    person.height_cm = height_cm
    person.ideal_type = ideal_type
    person.notes = notes
    person.alias = alias
    if AUTH_ENABLED:
        if owner_user_id.strip():
            try:
                person.owner_user_id = int(owner_user_id)
            except ValueError:
                person.owner_user_id = None
        else:
            person.owner_user_id = None

        # visibility 변경은 owner (또는 책임자) 만 가능
        can_change_vis = bool(actor and (actor.is_owner or person.owner_user_id == actor.id))
        if can_change_vis:
            # 변경 전 공개 상태 스냅샷 (audience 확대 감지용)
            old_vis = person.visibility
            old_allowed = set(session.exec(
                select(PersonAllowedAdmin.user_id).where(
                    PersonAllowedAdmin.person_id == person.id
                )
            ).all())

            try:
                new_vis = PersonVisibility(visibility)
            except ValueError:
                new_vis = PersonVisibility.PUBLIC
            person.visibility = new_vis
            # 기존 허용 목록 비우고 다시 채움
            old = session.exec(
                select(PersonAllowedAdmin).where(PersonAllowedAdmin.person_id == person.id)
            ).all()
            for paa in old:
                session.delete(paa)
            new_allowed: set[int] = set()
            if new_vis == PersonVisibility.RESTRICTED:
                for uid in allowed_admins:
                    try:
                        iuid = int(uid)
                    except (ValueError, TypeError):
                        continue
                    session.add(PersonAllowedAdmin(person_id=person.id, user_id=iuid))
                    new_allowed.add(iuid)

            # 공개 대상이 바뀌었으면 (범위 변경 또는 RESTRICTED 허용목록 변경) →
            # 새로 볼 수 있게 된 사람에게만 알림 (중복 방지는 notify 내부 PersonNotified).
            audience_changed = (old_vis != new_vis) or (
                new_vis == PersonVisibility.RESTRICTED and old_allowed != new_allowed
            )
            if audience_changed:
                _notify_audience_change = True

    person.updated_at = datetime.utcnow()
    session.add(person)

    existing_count = len(person.photos)
    for i, upload in enumerate(photos):
        if not upload.filename:
            continue
        if existing_count + i >= MAX_PHOTOS:
            break
        rel = _save_photo(person.id, upload)
        session.add(Photo(person_id=person.id, filename=rel, order=existing_count + i))
    session.commit()

    # 공개 대상이 확대됐으면 새로 볼 수 있게 된 마담뚜에게만 알림 (백그라운드).
    if _notify_audience_change:
        background_tasks.add_task(
            notify_person_audience,
            person.id,
            actor.id if actor and actor.id else None,
            False,  # is_new=False → '📢 새로 공개된 매물'
        )
    return RedirectResponse(f"/persons/{person.id}", status_code=303)


@router.post("/{person_id}/status")
def set_status_override(
    person_id: int,
    request: Request,
    status: str = Form(...),  # "auto" 또는 PersonStatus 값
    session: Session = Depends(get_session),
):
    """담당자가 매물 상태를 수동 오버라이드.
    - status="auto" → 오버라이드 해제 (다시 Encounter 들로부터 derive)
    - status=<PersonStatus> → 그 값으로 고정 (UNAVAILABLE 포함 4개)

    권한: _require_edit (owner 본인 또는 책임자). 수정 가능한 사람만 변경 가능."""
    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_edit(person, request, session)
    actor = get_current_user(request, session)

    before = person.status_override.value if person.status_override else "auto"
    new_value: Optional[PersonStatus]
    if status == "auto":
        new_value = None
    else:
        try:
            new_value = PersonStatus(status)
        except ValueError:
            raise HTTPException(400, f"잘못된 상태값: {status}")

    if person.status_override == new_value:
        # 변경 없음 → 그대로 redirect
        return RedirectResponse(
            request.headers.get("referer") or f"/persons/{person.id}",
            status_code=303,
        )

    person.status_override = new_value
    person.updated_at = datetime.utcnow()
    session.add(person)
    after = new_value.value if new_value else "auto"
    log_activity(
        session, actor, "person.status_override",
        target_type="person", target_id=person.id,
        summary=f"{person.public_id} 상태 {before} → {after}",
    )
    session.commit()
    return RedirectResponse(
        request.headers.get("referer") or f"/persons/{person.id}",
        status_code=303,
    )


@router.post("/{person_id}/star")
def toggle_star(
    person_id: int,
    request: Request,
    session: Session = Depends(get_session),
):
    """⭐ 즐겨찾기 토글. 매물을 볼 수 있으면 토글 가능 (공개 범위 안의 모든 마담뚜).
    포스트 후엔 referer 로 돌아가 — 카드 그리드에서도, 상세 페이지에서도 무방하게."""
    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_view(person, request, session)
    person.is_starred = not person.is_starred
    session.add(person)
    actor = get_current_user(request, session)
    log_activity(
        session, actor,
        "person.star" if person.is_starred else "person.unstar",
        target_type="person", target_id=person.id,
        summary=f"{person.public_id} {'⭐' if person.is_starred else '☆'}",
    )
    session.commit()
    back = request.headers.get("referer", f"/persons/{person.id}")
    return RedirectResponse(back, status_code=303)


@router.post("/{person_id}/delete")
def delete_person(person_id: int, request: Request, session: Session = Depends(get_session)):
    """하드 삭제: Person + Photo + 디스크 파일 + PersonRevision 모두 제거.
    Encounter는 보존하되, 이 사람이 등장한 행은 FK를 NULL로 끊고
    public_id 스냅샷 + (deleted) 표시를 박아 이력 가독성을 유지한다.
    """
    from ..models import PersonRevision

    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "Person not found")
    _require_edit(person, request, session)

    snapshot = f"{person.public_id} (deleted)"
    related = session.exec(
        select(Encounter).where(
            (Encounter.person_a_id == person.id)
            | (Encounter.person_b_id == person.id)
        )
    ).all()
    for e in related:
        if e.person_a_id == person.id:
            e.person_a_id = None
            e.person_a_snapshot = snapshot
        if e.person_b_id == person.id:
            e.person_b_id = None
            e.person_b_snapshot = snapshot
        session.add(e)

    # PersonRevision은 그 사람의 이력이므로 함께 삭제 (FK 무결성 + 정책: 매물 삭제 시 완전 제거)
    revs = session.exec(
        select(PersonRevision).where(PersonRevision.person_id == person.id)
    ).all()
    for r in revs:
        session.delete(r)

    # 이 매물이 등장한 IntroductionRequest 도 정리 (양쪽 FK)
    reqs = session.exec(
        select(IntroductionRequest).where(
            (IntroductionRequest.my_person_id == person.id)
            | (IntroductionRequest.their_person_id == person.id)
        )
    ).all()
    for r in reqs:
        session.delete(r)

    # PersonAllowedAdmin (visibility allowlist) 정리
    paas = session.exec(
        select(PersonAllowedAdmin).where(PersonAllowedAdmin.person_id == person.id)
    ).all()
    for paa in paas:
        session.delete(paa)

    person_dir = UPLOAD_DIR / str(person.id)
    actor = get_current_user(request, session)
    public_id_snap = person.public_id
    session.delete(person)
    log_activity(
        session, actor, "person.delete",
        target_type="person", target_id=person_id,
        summary=f"{public_id_snap} 삭제",
    )
    session.commit()

    if person_dir.exists():
        shutil.rmtree(person_dir, ignore_errors=True)
    return RedirectResponse("/persons", status_code=303)


@router.get("/{person_id}/photos/zip")
def download_photos_zip(
    person_id: int, request: Request, session: Session = Depends(get_session)
):
    """매물의 모든 사진을 zip 으로 일괄 다운로드. 썸네일 제외, 원본만.
    파일명: {public_id}_photos.zip / 안에 {public_id}_1.jpg, _2.jpg ... 순서대로."""
    import io
    import zipfile
    from fastapi.responses import StreamingResponse

    person = session.get(Person, person_id)
    if not person:
        raise HTTPException(404, "매물을 찾을 수 없습니다")
    _require_view(person, request, session)

    photos = sorted(person.photos, key=lambda p: p.order)
    if not photos:
        raise HTTPException(404, "이 매물엔 사진이 없습니다")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as zf:
        added = 0
        for i, p in enumerate(photos, 1):
            src = UPLOAD_DIR / p.filename
            if not src.exists():
                continue  # DB 엔 있는데 파일 사라진 경우 스킵
            ext = src.suffix.lower() or ".jpg"
            arcname = f"{person.public_id}_{i}{ext}"
            zf.write(src, arcname)
            added += 1
    if added == 0:
        raise HTTPException(404, "사진 파일을 찾을 수 없습니다 (디스크에서 누락)")
    buf.seek(0)
    log_activity(
        session, get_current_user(request, session), "person.photos_zip",
        target_type="person", target_id=person.id,
        summary=f"{person.public_id} 사진 {added}장 zip 다운로드",
    )
    session.commit()
    filename = f"{person.public_id}_photos.zip"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/{person_id}/photos/{photo_id}/delete")
def delete_photo(
    person_id: int, photo_id: int, request: Request, session: Session = Depends(get_session)
):
    photo = session.get(Photo, photo_id)
    if not photo or photo.person_id != person_id:
        raise HTTPException(404, "Photo not found")
    person = session.get(Person, person_id)
    if person:
        _require_edit(person, request, session)
    file_path = UPLOAD_DIR / photo.filename
    session.delete(photo)
    session.commit()
    if file_path.exists():
        file_path.unlink(missing_ok=True)
    return RedirectResponse(f"/persons/{person_id}/edit", status_code=303)
