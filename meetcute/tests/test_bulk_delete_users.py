"""마담뚜 관리 — 여러 명 선택 일괄 삭제."""


def _reg(c, e):
    c.cookies.clear()
    c.post("/auth/register", data={"email": e, "password": "pw12345678", "password_confirm": "pw12345678"})


def _login(c, e):
    c.cookies.clear()
    c.post("/auth/login", data={"email": e, "password": "pw12345678"})


def _ids(session, *emails):
    from app.auth import find_user_by_email
    session.expire_all()
    return [find_user_by_email(session, e).id for e in emails]


def test_bulk_delete_multiple(client, session):
    from app.auth import find_user_by_email
    for e in ("boss@x.com", "a@x.com", "b@x.com", "c@x.com"):
        _reg(client, e)
    _login(client, "boss@x.com")
    a, b, c = _ids(session, "a@x.com", "b@x.com", "c@x.com")
    # 중복 값(모바일/PC 체크박스 둘 다)도 OK
    r = client.post("/users/bulk-delete", data={"user_ids": [a, b, a]}, follow_redirects=False)
    assert r.status_code == 303
    session.expire_all()
    assert find_user_by_email(session, "a@x.com") is None
    assert find_user_by_email(session, "b@x.com") is None
    assert find_user_by_email(session, "c@x.com") is not None


def test_bulk_delete_skips_self(client, session):
    from app.auth import find_user_by_email
    _reg(client, "boss@x.com"); _reg(client, "a@x.com")
    _login(client, "boss@x.com")
    me, a = _ids(session, "boss@x.com", "a@x.com")
    client.post("/users/bulk-delete", data={"user_ids": [me, a]}, follow_redirects=False)
    session.expire_all()
    assert find_user_by_email(session, "boss@x.com") is not None
    assert find_user_by_email(session, "a@x.com") is None


def test_bulk_delete_empty_is_noop(client, session):
    _reg(client, "boss@x.com")
    _login(client, "boss@x.com")
    r = client.post("/users/bulk-delete", data={}, follow_redirects=False)
    assert r.status_code == 303


def test_bulk_delete_owner_only(client, session):
    from app.auth import find_user_by_email
    _reg(client, "boss@x.com"); _reg(client, "m@x.com"); _reg(client, "a@x.com")
    _login(client, "boss@x.com")
    m, a = _ids(session, "m@x.com", "a@x.com")
    client.post(f"/users/{m}/toggle-admin")  # m 은 마담뚜(책임자 아님)
    _login(client, "m@x.com")
    client.post("/users/bulk-delete", data={"user_ids": [a]}, follow_redirects=False)
    session.expire_all()
    assert find_user_by_email(session, "a@x.com") is not None


def test_list_page_has_checkboxes(client, session):
    _reg(client, "boss@x.com"); _reg(client, "a@x.com")
    _login(client, "boss@x.com")
    r = client.get("/users")
    assert r.status_code == 200
    assert 'form="bulk-delete"' in r.text
    assert "선택 삭제" in r.text


def test_get_on_post_only_urls_redirects(client, session):
    _reg(client, "boss@x.com"); _reg(client, "a@x.com")
    _login(client, "boss@x.com")
    (a,) = _ids(session, "a@x.com")
    for url in ("/users/bulk-delete", f"/users/{a}/delete", f"/users/{a}/toggle-admin"):
        r = client.get(url, follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == "/users", url
    # GET 으로는 아무것도 안 바뀜
    from app.auth import find_user_by_email
    session.expire_all()
    u = find_user_by_email(session, "a@x.com")
    assert u is not None and not u.is_admin
