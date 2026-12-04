"""매물 양도 — 삭제된 계정 매물 넘기기, 삭제 시 자동 이관, '넘어온 매물' 필터."""


def _reg(c, e):
    c.cookies.clear()
    c.post("/auth/register", data={"email": e, "password": "pw12345678", "password_confirm": "pw12345678"})


def _login(c, e):
    c.cookies.clear()
    c.post("/auth/login", data={"email": e, "password": "pw12345678"})


def _user(session, e):
    from app.auth import find_user_by_email
    session.expire_all()
    return find_user_by_email(session, e)


def _mk(session, pid, owner_id):
    from app.models import Gender, Person
    p = Person(public_id=pid, gender=Gender(pid[0]), birth_year=95, height_cm=170,
               location="서울", owner_user_id=owner_id)
    session.add(p); session.commit(); session.refresh(p)
    return p


def _orphan_setup(client, session):
    """옛 방식(매물 이관 없이)으로 삭제된 계정의 매물 2개 + 신규 마담뚜."""
    from app.models import User
    _reg(client, "boss@x.com"); _reg(client, "protein@x.com"); _reg(client, "new@x.com")
    old = _user(session, "protein@x.com")
    old_id, old_name = old.id, old.display_name
    _mk(session, "F-001", old_id); _mk(session, "M-001", old_id)
    session.delete(session.get(User, old_id)); session.commit()   # 옛 삭제 = 매물 방치
    _login(client, "boss@x.com")
    new = _user(session, "new@x.com")
    client.post(f"/users/{new.id}/toggle-admin")
    return old_id, old_name, _user(session, "new@x.com")


def test_users_page_shows_orphaned_persons_with_old_name(client, session):
    old_id, old_name, _ = _orphan_setup(client, session)
    r = client.get("/users")
    assert r.status_code == 200
    assert "매물 양도" in r.text
    assert f"{old_name} (삭제된 계정)" in r.text
    assert "매물 2개" in r.text


def test_transfer_orphans_to_new_admin_and_filter(client, session):
    from app.models import Person
    from sqlmodel import select
    old_id, old_name, new = _orphan_setup(client, session)
    r = client.post("/users/transfer-persons",
                    data={"from_owner_id": old_id, "to_user_id": new.id}, follow_redirects=False)
    assert r.status_code == 303 and "transferred=2" in r.headers["location"]
    session.expire_all()
    ps = session.exec(select(Person)).all()
    assert {p.owner_user_id for p in ps} == {new.id}
    assert {p.transferred_from for p in ps} == {old_name}

    # 넘어온 매물 필터
    _mk(session, "F-002", _user(session, "boss@x.com").id)  # 넘어온 거 아님
    r = client.get("/persons?view=card&owner=transferred")
    assert "F-001" in r.text and "M-001" in r.text and "F-002" not in r.text
    assert f"{old_name} 에게서 넘어옴" in r.text
    r = client.get(f"/persons?view=list&owner=from:{old_name}")
    assert "F-001" in r.text and "F-002" not in r.text
    r = client.get("/persons?view=list")
    assert "넘어온 매물 전체" in r.text


def test_transfer_target_must_be_admin(client, session):
    old_id, _, _ = _orphan_setup(client, session)
    _reg(client, "pending@x.com")
    _login(client, "boss@x.com")
    pend = _user(session, "pending@x.com")
    r = client.post("/users/transfer-persons", data={"from_owner_id": old_id, "to_user_id": pend.id},
                    follow_redirects=False)
    assert r.status_code == 400


def test_transfer_owner_only(client, session):
    old_id, _, new = _orphan_setup(client, session)
    _login(client, "new@x.com")   # 마담뚜지만 책임자 아님
    client.post("/users/transfer-persons", data={"from_owner_id": old_id, "to_user_id": new.id})
    from app.models import Person
    from sqlmodel import select
    session.expire_all()
    assert {p.owner_user_id for p in session.exec(select(Person)).all()} == {old_id}


def test_delete_user_moves_persons_to_owner_and_clears_allowlist(client, session):
    from app.models import Person, PersonAllowedAdmin
    from sqlmodel import select
    _reg(client, "boss@x.com"); _reg(client, "m@x.com"); _reg(client, "z@x.com")
    _login(client, "boss@x.com")
    m = _user(session, "m@x.com"); m_id, m_name = m.id, m.display_name
    client.post(f"/users/{m_id}/toggle-admin")
    p = _mk(session, "F-001", m_id)
    other = _mk(session, "M-009", _user(session, "boss@x.com").id)
    session.add(PersonAllowedAdmin(person_id=other.id, user_id=m_id)); session.commit()

    client.post(f"/users/{m_id}/delete")
    session.expire_all()
    boss = _user(session, "boss@x.com")
    p = session.get(Person, p.id)
    assert p.owner_user_id == boss.id
    assert p.transferred_from == m_name
    assert session.exec(select(PersonAllowedAdmin).where(PersonAllowedAdmin.user_id == m_id)).all() == []

    # 새 가입자가 같은 id 를 재사용해도 매물을 넘겨받지 않음
    _reg(client, "reuse@x.com")
    session.expire_all()
    assert session.get(Person, p.id).owner_user_id == boss.id


def test_bulk_delete_moves_persons(client, session):
    from app.models import Person
    _reg(client, "boss@x.com"); _reg(client, "a@x.com"); _reg(client, "b@x.com")
    _login(client, "boss@x.com")
    a, b = _user(session, "a@x.com"), _user(session, "b@x.com")
    pa = _mk(session, "F-001", a.id); pb = _mk(session, "M-001", b.id)
    client.post("/users/bulk-delete", data={"user_ids": [a.id, b.id]})
    session.expire_all()
    boss = _user(session, "boss@x.com")
    assert session.get(Person, pa.id).owner_user_id == boss.id
    assert session.get(Person, pb.id).owner_user_id == boss.id


def test_transferred_info_owner_only(client, session):
    """양도 필터·배지는 책임자에게만. 다른 마담뚜는 필터 무시 + 배지 X."""
    old_id, old_name, new = _orphan_setup(client, session)
    client.post("/users/transfer-persons", data={"from_owner_id": old_id, "to_user_id": new.id})
    _mk(session, "F-050", new.id)  # 넘어온 거 아님
    _login(client, "new@x.com")    # 받은 사람이지만 책임자 아님
    r = client.get("/persons?view=card")
    assert "넘어온 매물" not in r.text and "넘어옴" not in r.text and "📦" not in r.text
    r = client.get("/persons?view=card&owner=transferred")
    assert "F-050" in r.text  # 필터 무시 → 전체 보임
    _login(client, "boss@x.com")
    r = client.get("/persons?view=card")
    assert "넘어온 매물 전체" in r.text and f"{old_name} 에게서 넘어옴" in r.text
