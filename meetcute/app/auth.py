"""인증/권한 헬퍼.

전략:
  - 세션 쿠키(서명됨)에 user_id 저장. 무인증 액세스 시 /auth/login 으로 리다이렉트.
  - require_login: 로그인 필수 페이지용 (관리자 아니어도 됨; pending 페이지 등)
  - require_admin: 관리자 전용. 로그인은 됐지만 비관리자면 /auth/pending 으로.
  - 첫 가입자(=DB의 첫 User)는 자동으로 is_admin=True (부트스트랩).
  - AUTH_ENABLED=False 이면 모든 보호 의존성이 합성 'local' 관리자를 돌려주고
    인증 검사를 건너뜀. 토글은 config.AUTH_ENABLED 한 줄.
  - 로그인 무차별 대입: 동일 IP 가 LOGIN_LOCKOUT_THRESHOLD 회 실패하면
    LOGIN_LOCKOUT_WINDOW 초 동안 잠금. 인메모리 (재시작 시 리셋).
"""
import hashlib
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Optional

import bcrypt
from fastapi import Depends, HTTPException, Request
from sqlmodel import Session, func, select

from .config import AUTH_ENABLED
from .database import get_session
from .models import PasswordResetToken, User


PASSWORD_RESET_TOKEN_TTL_MINUTES = 30


# 인증이 꺼졌을 때 모든 라우터가 받게 되는 가짜 관리자. DB에 저장되지 않음.
LOCAL_ADMIN = User(
    id=0,
    email="(local)",
    password_hash="",
    nickname="(나)",
    is_admin=True,
    is_owner=True,
    created_at=datetime.utcnow(),
)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def user_count(session: Session) -> int:
    return session.exec(select(func.count()).select_from(User)).one()


def _hash_reset_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def create_password_reset_token(session: Session, user: User) -> str:
    """user 에 대한 새 reset token 발급. 같은 user 의 기존 미사용 토큰은 즉시 만료.
    raw token (URL-safe 43자) 반환 — 호출 측이 텔레그램으로 보냄."""
    return _create_password_reset_secret(session, user, secrets.token_urlsafe(32))


def create_password_reset_code(session: Session, user: User) -> str:
    """user 에 대한 6자리 숫자 코드 발급. 같은 user 의 기존 미사용 토큰 무효화.
    코드는 텔레그램으로 발송, 사용자는 웹 페이지에서 직접 입력."""
    # secrets.randbelow 로 균등분포 6자리 (000000-999999)
    code = f"{secrets.randbelow(1_000_000):06d}"
    return _create_password_reset_secret(session, user, code)


def _create_password_reset_secret(session: Session, user: User, raw: str) -> str:
    """공통 발급 로직 — 기존 활성 토큰 무효화 + 새 토큰 row 추가."""
    existing = session.exec(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at == None,  # noqa: E711
        )
    ).all()
    now = datetime.utcnow()
    for t in existing:
        t.used_at = now
        session.add(t)
    token = PasswordResetToken(
        user_id=user.id,
        token_hash=_hash_reset_token(raw),
        expires_at=now + timedelta(minutes=PASSWORD_RESET_TOKEN_TTL_MINUTES),
    )
    session.add(token)
    session.commit()
    return raw


def consume_password_reset_token(
    session: Session, raw_token: str, user: Optional[User] = None,
) -> Optional[User]:
    """raw token 검증 + 즉시 used_at 마킹. 성공 시 User, 실패 시 None.

    user 지정 시: 그 user 의 활성 토큰 중 hash 일치하는 것만 매칭 (코드 모드: 다른
    user 의 코드 충돌 방지). user=None: 전역 hash 매칭 (링크 모드 — 토큰 자체가
    글로벌 unique 보장).
    """
    if not raw_token:
        return None
    h = _hash_reset_token(raw_token)
    q = select(PasswordResetToken).where(
        PasswordResetToken.token_hash == h,
        PasswordResetToken.used_at == None,  # noqa: E711
    )
    if user is not None:
        q = q.where(PasswordResetToken.user_id == user.id)
    token = session.exec(q).first()
    if not token:
        return None
    if datetime.utcnow() > token.expires_at:
        return None
    target_user = user if user is not None else session.get(User, token.user_id)
    if not target_user:
        return None
    token.used_at = datetime.utcnow()
    session.add(token)
    session.commit()
    return target_user


def find_user_by_email(session: Session, email: str) -> Optional[User]:
    """이메일로 유저 찾기. email 컬럼은 Fernet 으로 암호화돼 있어 (비결정적)
    DB WHERE 가 못 쓰니, 전체 스캔 후 복호화-비교. 마담뚜 수가 작아 비용 무시."""
    norm = email.strip().lower()
    if not norm:
        return None
    for u in session.exec(select(User)).all():
        if (u.email or "").strip().lower() == norm:
            return u
    return None


# ─── 로그인 무차별 대입 차단 (in-memory) ────────────────────────────────────
LOGIN_LOCKOUT_THRESHOLD = 5
LOGIN_LOCKOUT_WINDOW = 600  # 초 (10분)
_failed_attempts: dict[str, list[float]] = defaultdict(list)


def _client_ip(request: Request) -> str:
    """cloudflared 같은 프록시 뒤에서도 진짜 IP 잡기."""
    fwd = request.headers.get("x-forwarded-for") or ""
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"


def login_is_locked(request: Request) -> bool:
    ip = _client_ip(request)
    now = time.time()
    fresh = [t for t in _failed_attempts[ip] if now - t < LOGIN_LOCKOUT_WINDOW]
    _failed_attempts[ip] = fresh
    return len(fresh) >= LOGIN_LOCKOUT_THRESHOLD


def record_login_failure(request: Request) -> None:
    _failed_attempts[_client_ip(request)].append(time.time())


def reset_login_failures(request: Request) -> None:
    _failed_attempts.pop(_client_ip(request), None)


def get_current_user(
    request: Request, session: Session = Depends(get_session)
) -> Optional[User]:
    if not AUTH_ENABLED:
        return LOCAL_ADMIN
    uid = request.session.get("user_id")
    if not uid:
        return None
    user = session.get(User, uid)
    if not user:
        request.session.clear()
        return None
    # 세션 캐시된 권한 정보를 매 요청마다 최신화 (책임자가 권한 바꿔도 즉시 반영)
    request.session["is_admin"] = user.is_admin
    request.session["is_owner"] = user.is_owner
    return user


def require_login(
    request: Request, session: Session = Depends(get_session)
) -> User:
    if not AUTH_ENABLED:
        return LOCAL_ADMIN
    user = get_current_user(request, session)
    if user is None:
        raise HTTPException(
            status_code=303,
            detail="Login required",
            headers={"Location": "/auth/login"},
        )
    return user


def require_admin(user: User = Depends(require_login)) -> User:
    if not AUTH_ENABLED:
        return LOCAL_ADMIN
    if not user.is_admin:
        raise HTTPException(
            status_code=303,
            detail="Admin access required",
            headers={"Location": "/auth/pending"},
        )
    return user


# ── 사진(/uploads) 전용 가벼운 마담뚜 확인 ────────────────────────────
# 목록 화면은 썸네일 수십 장을 동시에 요청 → 요청마다 DB 연결을 잡으면 풀(QueuePool)이
# 고갈돼 30초 타임아웃 500. 마담뚜 id 목록을 30초마다 한 번만 읽어 메모리에 캐시.
_ADMIN_IDS_TTL = 30.0
_admin_ids_cache: dict = {"ids": frozenset(), "at": 0.0}


def _admin_ids() -> frozenset:
    now = time.time()
    if now - _admin_ids_cache["at"] < _ADMIN_IDS_TTL:
        return _admin_ids_cache["ids"]
    from .database import engine
    with Session(engine) as s:
        ids = frozenset(s.exec(select(User.id).where(User.is_admin == True)).all())  # noqa: E712
    _admin_ids_cache.update(ids=ids, at=now)
    return ids


def invalidate_admin_cache() -> None:
    _admin_ids_cache["at"] = 0.0


def require_admin_light(request: Request) -> None:
    """DB 세션 없이 마담뚜 여부 확인 (사진 서빙용). 권한 변경은 최대 30초 내 반영."""
    if not AUTH_ENABLED:
        return
    uid = request.session.get("user_id")
    if not uid:
        raise HTTPException(status_code=303, detail="Login required",
                            headers={"Location": "/auth/login"})
    if uid not in _admin_ids():
        raise HTTPException(status_code=303, detail="Admin access required",
                            headers={"Location": "/auth/pending"})


def require_owner(user: User = Depends(require_admin)) -> User:
    """책임자 전용 페이지 (유저 관리 등). AUTH=off 면 LOCAL_ADMIN 항상 통과."""
    if not AUTH_ENABLED:
        return LOCAL_ADMIN
    if not user.is_owner:
        from urllib.parse import quote
        # HTTP 헤더는 latin-1 → 한글 쿼리스트링은 URL-encode 필수
        raise HTTPException(
            status_code=303,
            detail="책임자 권한 필요",
            headers={"Location": "/?err=" + quote("책임자만 접근 가능합니다")},
        )
    return user


def login_user(request: Request, user: User) -> None:
    request.session["user_id"] = user.id
    request.session["user_email"] = user.email
    request.session["is_admin"] = user.is_admin
    request.session["is_owner"] = user.is_owner


def logout_user(request: Request) -> None:
    request.session.clear()
