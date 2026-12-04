"""디스크 남은 공간 감시 → 책임자 텔레그램 경고.

2026-12 맥북 디스크가 꽉 차(16MB) DB 쓰기가 전부 실패한 사고 재발 방지.

- 10분마다 data/ 가 있는 디스크의 남은 공간 확인
- 경고(기본 5GB 미만): 6시간에 1번
- 위험(기본 1GB 미만): 1시간에 1번
- 경고 후 다시 기준 이상으로 회복되면 '회복' 알림 1번
- 디스크가 꽉 찬 상황에서도 돌아야 하므로 상태는 메모리에만 둠 (DB 쓰기 X)

환경변수:
  MEETCUTE_DISK_WARN_GB      (기본 5)
  MEETCUTE_DISK_CRITICAL_GB  (기본 1)
"""
import asyncio
import logging
import os
import shutil
import time
from typing import Optional

from sqlmodel import Session, select

from .config import AUTH_ENABLED, DATA_DIR

logger = logging.getLogger("meetcute.disk")

WARN_GB = float(os.getenv("MEETCUTE_DISK_WARN_GB", "5"))
CRITICAL_GB = float(os.getenv("MEETCUTE_DISK_CRITICAL_GB", "1"))
CHECK_SECONDS = 10 * 60
WARN_COOLDOWN = 6 * 60 * 60
CRITICAL_COOLDOWN = 60 * 60

# level 은 '마지막으로 실제 발송한' 레벨 → 못 보낸 경고는 다음 확인 때 바로 재시도.
# 서버 재시작(코드 업데이트 리로드)마다 알림이 다시 가지 않도록 작은 파일에도 저장.
# 파일 쓰기가 실패해도(디스크 꽉 참) 메모리 상태로 계속 동작.
_STATE_FILE = DATA_DIR / ".disk_alert_state.json"
_state: dict = {"level": "ok", "last_sent": 0.0, "loaded": False}


def _load_state() -> None:
    if _state.get("loaded"):
        return
    _state["loaded"] = True
    try:
        import json
        d = json.loads(_STATE_FILE.read_text())
        if d.get("level") in ("ok", "warn", "critical"):
            _state["level"] = d["level"]
            _state["last_sent"] = float(d.get("last_sent", 0))
    except Exception:  # noqa: BLE001
        pass


def _save_state() -> None:
    try:
        import json
        _STATE_FILE.write_text(json.dumps({"level": _state["level"], "last_sent": _state["last_sent"]}))
    except Exception:  # noqa: BLE001
        pass


def free_gb(path=DATA_DIR) -> tuple[float, float]:
    u = shutil.disk_usage(path)
    return u.free / 1024**3, u.total / 1024**3


def _level(free: float) -> str:
    if free < CRITICAL_GB:
        return "critical"
    if free < WARN_GB:
        return "warn"
    return "ok"


def _owner_chat_ids() -> list[str]:
    from .database import engine
    from .models import User
    with Session(engine) as s:
        return [
            u.telegram_chat_id
            for u in s.exec(select(User).where(User.is_owner == True)).all()  # noqa: E712
            if u.telegram_chat_id
        ]


def _message(level: str, free: float, total: float) -> str:
    used_pct = 100 - (free / total * 100 if total else 0)
    if level == "ok":
        return (
            "✅ <b>디스크 공간 회복</b>\n\n"
            f"남은 공간: <b>{free:.1f} GB</b> / {total:.0f} GB (사용 {used_pct:.0f}%)"
        )
    head = "🚨 <b>디스크 거의 꽉 참 — 저장 실패 임박</b>" if level == "critical" \
        else "⚠️ <b>디스크 공간 부족</b>"
    return (
        f"{head}\n\n"
        f"남은 공간: <b>{free:.2f} GB</b> / {total:.0f} GB (사용 {used_pct:.0f}%)\n"
        f"기준: 경고 {WARN_GB:g} GB · 위험 {CRITICAL_GB:g} GB 미만\n\n"
        "공간이 0 에 가까워지면 가입·삭제·수정 등 모든 저장이 실패해요.\n"
        "→ 맥 시스템 설정 › 일반 › 저장 공간 에서 안 쓰는 앱/큰 파일 정리 후 휴지통 비우기\n"
        "⚠️ meetcute/data 폴더와 .encryption_key 는 지우지 마세요."
    )


def check_disk_and_alert(now: Optional[float] = None, send=None, chat_ids=None) -> Optional[str]:
    """한 번 확인. 알림을 보냈으면 보낸 레벨('warn'/'critical'/'ok'), 아니면 None.
    send/chat_ids 는 테스트 주입용."""
    now = time.time() if now is None else now
    _load_state()
    free, total = free_gb()
    level = _level(free)
    prev = _state["level"]  # 마지막으로 '실제 알림을 보낸' 레벨

    should = False
    if level == "ok":
        should = prev != "ok"  # 회복 알림 1번
    elif level != prev:
        should = True  # 레벨 바뀜 (ok→warn, warn→critical, critical→warn)
    else:
        cooldown = CRITICAL_COOLDOWN if level == "critical" else WARN_COOLDOWN
        should = now - _state["last_sent"] >= cooldown

    if not should:
        return None

    if send is None:
        from .notifications import send_telegram, telegram_enabled
        if not telegram_enabled():
            return None
        send = send_telegram
    ids = chat_ids if chat_ids is not None else _owner_chat_ids()
    if not ids:
        return None
    msg = _message(level, free, total)
    for c in ids:
        try:
            send(c, msg)
        except Exception:  # noqa: BLE001
            pass
    _state["level"] = level
    _state["last_sent"] = now
    _save_state()
    logger.warning(f"disk alert sent: level={level} free={free:.2f}GB")
    return level


async def disk_watch_loop():
    if not AUTH_ENABLED:
        return
    await asyncio.sleep(30)
    while True:
        try:
            await asyncio.to_thread(check_disk_and_alert)
        except Exception as e:  # noqa: BLE001
            logger.warning(f"disk watch error: {e}")
        await asyncio.sleep(CHECK_SECONDS)
