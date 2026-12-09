"""책임자 (is_owner) 전용 유저 관리. 권한 토글 / 삭제 / 비번 강제 리셋."""
import secrets

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import func
from sqlmodel import Session, delete, select

from ..auth import hash_password, invalidate_admin_cache, require_owner
from ..database import get_session
from ..models import ActivityLog, Person, PersonAllowedAdmin, User
from ..services.activity_log import log_activity
from ..templating import templates

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_class=HTMLResponse)
def list_users(
    request: Request,
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    users = session.exec(select(User).order_by(User.created_at)).all()
    return templates.TemplateResponse(
        request,
        "users/list.html",
        {
            "users": users,
            "current_user": current_user,
            "transfer_sources": _transfer_sources(session, users),
            "transfer_targets": [u for u in users if u.is_admin],
            "transferred": request.query_params.get("transferred"),
        },
    )


def _deleted_user_name(session: Session, uid: int) -> str:
    """삭제된 계정의 옛 닉네임 — 활동 로그(actor_display)에서 복원."""
    row = session.exec(
        select(ActivityLog.actor_display)
        .where(ActivityLog.actor_user_id == uid, ActivityLog.actor_display != "")
        .order_by(ActivityLog.id.desc())
        .limit(1)
    ).first()
    return row or f"#{uid}"


def _transfer_sources(session: Session, users: list[User]) -> list[dict]:
    """매물을 가진 계정 목록 (삭제된 계정 포함) — 양도 '보내는 쪽' 선택지."""
    rows = session.exec(
        select(Person.owner_user_id, func.count(Person.id))
        .where(Person.owner_user_id != None)  # noqa: E711
        .group_by(Person.owner_user_id)
    ).all()
    by_id = {u.id: u for u in users}
    out = []
    for uid, cnt in rows:
        u = by_id.get(uid)
        if u:
            out.append({"id": uid, "label": u.display_name, "count": cnt, "deleted": False})
        else:
            out.append({"id": uid, "label": _deleted_user_name(session, uid), "count": cnt, "deleted": True})
    # 삭제된 계정 먼저 (양도가 급한 쪽), 그다음 매물 많은 순
    out.sort(key=lambda x: (not x["deleted"], -x["count"]))
    return out


def _reassign_persons(session: Session, from_id: int, to_id: int, from_name: str) -> int:
    from datetime import datetime
    persons = session.exec(select(Person).where(Person.owner_user_id == from_id)).all()
    now = datetime.utcnow()
    for p in persons:
        p.owner_user_id = to_id
        p.transferred_from = from_name[:128]
        p.transferred_at = now
        session.add(p)
    return len(persons)


def _detach_user(session: Session, user: User, heir: User) -> int:
    """유저 삭제 직전 정리: 매물은 heir(삭제한 책임자)에게 이관, 비공개 허용목록에서 제거.
    (SQLite 는 삭제된 id 를 새 가입자에게 재사용할 수 있어 남겨두면 엉뚱한 사람이 넘겨받음)"""
    n = _reassign_persons(session, user.id, heir.id, user.display_name)
    session.exec(delete(PersonAllowedAdmin).where(PersonAllowedAdmin.user_id == user.id))
    return n


@router.post("/transfer-persons")
def transfer_persons(
    from_owner_id: int = Form(...),
    to_user_id: int = Form(...),
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    """한 계정(삭제된 계정 포함)의 매물 전체를 다른 마담뚜에게 양도. 책임자 전용."""
    if from_owner_id == to_user_id:
        return RedirectResponse("/users", status_code=303)
    target = session.get(User, to_user_id)
    if not target or not target.is_admin:
        raise HTTPException(400, "받는 사람은 마담뚜여야 합니다 (먼저 승격해 주세요)")
    src = session.get(User, from_owner_id)
    src_name = src.display_name if src else _deleted_user_name(session, from_owner_id)
    n = _reassign_persons(session, from_owner_id, to_user_id, src_name)
    log_activity(
        session, current_user, "person.transfer",
        target_type="user", target_id=to_user_id,
        summary=f"매물 {n}개 양도: {src_name} → {target.display_name}",
    )
    session.commit()
    return RedirectResponse(f"/users?transferred={n}", status_code=303)


@router.post("/{user_id}/toggle-admin")
def toggle_admin(
    user_id: int,
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    target = session.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    # 마지막 마담뚜가 자기 자신을 강등하면 시스템에 관리자 0명 → 차단
    if target.is_admin and target.id == current_user.id:
        admin_count = len(
            session.exec(select(User).where(User.is_admin == True)).all()  # noqa: E712
        )
        if admin_count <= 1:
            raise HTTPException(
                400, "마지막 마담뚜는 강등할 수 없습니다 (먼저 다른 사람을 관리자로)"
            )

    target.is_admin = not target.is_admin
    session.add(target)
    log_activity(
        session, current_user, "user.promote",
        target_type="user", target_id=target.id,
        summary=f"{target.display_name} → 마담뚜 {'활성화' if target.is_admin else '강등'}",
    )
    session.commit()
    invalidate_admin_cache()
    return RedirectResponse("/users", status_code=303)


def _generate_temp_password() -> str:
    """임시 비번 — 책임자가 외부 채널로 전달용. 한 번 보여주고 사라짐.
    구성: 영문(대소문자) + 숫자, 14자. URL-safe 문자만 (구두점 안 섞음 — 받아쓰기 좋게)."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"  # 헷갈리는 0,O,1,l,I 제외
    return "".join(secrets.choice(alphabet) for _ in range(14))


@router.post("/{user_id}/reset-password", response_class=HTMLResponse)
def reset_password(
    request: Request,
    user_id: int,
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    """책임자가 다른 마담뚜 비밀번호 강제 리셋. 임시 비번 한 번 표시.
    텔레그램 미연동 마담뚜용 — 임시 비번은 외부 채널(전화/SMS/대면)로 전달."""
    target = session.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    temp = _generate_temp_password()
    target.password_hash = hash_password(temp)
    session.add(target)
    log_activity(
        session, current_user, "user.password_force_reset",
        target_type="user", target_id=target.id,
        summary=f"{target.display_name} 비번 강제 리셋 (책임자)",
    )
    session.commit()
    # 임시 비번은 한 번만 노출. 페이지 새로고침 X → URL 에 안 박음.
    return templates.TemplateResponse(
        request,
        "users/temp_password.html",
        {"target": target, "temp_password": temp, "current_user": current_user},
    )


@router.get("/bulk-delete")
@router.get("/transfer-persons")
@router.get("/{user_id}/delete")
@router.get("/{user_id}/toggle-admin")
def _post_only_redirect(current_user: User = Depends(require_owner)):
    """POST 전용 주소를 새로고침/뒤로가기로 GET 하면 'Method Not Allowed' 대신 목록으로."""
    return RedirectResponse("/users", status_code=303)


@router.post("/bulk-delete")
def bulk_delete_users(
    user_ids: list[int] = Form(default=[]),
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    """체크한 여러 유저 한 번에 삭제. 단건 삭제와 같은 규칙:
    자기 자신 제외, 삭제 후 마담뚜가 0명이 되면 전체 거부."""
    ids = {i for i in user_ids if i != current_user.id}
    if not ids:
        return RedirectResponse("/users", status_code=303)
    targets = session.exec(select(User).where(User.id.in_(list(ids)))).all()
    if not targets:
        return RedirectResponse("/users", status_code=303)

    admin_count = len(
        session.exec(select(User).where(User.is_admin == True)).all()  # noqa: E712
    )
    removing_admins = sum(1 for t in targets if t.is_admin)
    if admin_count - removing_admins < 1:
        raise HTTPException(400, "마담뚜가 한 명도 안 남게 되어 삭제할 수 없습니다")

    for t in targets:
        tid = t.id
        moved = _detach_user(session, t, current_user)
        session.delete(t)
        log_activity(
            session, current_user, "user.delete",
            target_type="user", target_id=tid,
            summary=f"{t.display_name} 삭제 (일괄)"
            + (f" (매물 {moved}개 → {current_user.display_name})" if moved else ""),
        )
    session.commit()
    invalidate_admin_cache()
    return RedirectResponse("/users", status_code=303)


@router.post("/{user_id}/delete")
def delete_user(
    user_id: int,
    current_user: User = Depends(require_owner),
    session: Session = Depends(get_session),
):
    target = session.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    if target.id == current_user.id:
        raise HTTPException(400, "자기 자신은 삭제할 수 없습니다")
    if target.is_admin:
        admin_count = len(
            session.exec(select(User).where(User.is_admin == True)).all()  # noqa: E712
        )
        if admin_count <= 1:
            raise HTTPException(400, "마지막 마담뚜는 삭제할 수 없습니다")
    target_id = target.id
    target_name = target.display_name
    moved = _detach_user(session, target, current_user)
    session.delete(target)
    log_activity(
        session, current_user, "user.delete",
        target_type="user", target_id=target_id,
        summary=f"{target_name} 삭제" + (f" (매물 {moved}개 → {current_user.display_name})" if moved else ""),
    )
    session.commit()
    invalidate_admin_cache()
    return RedirectResponse("/users", status_code=303)
