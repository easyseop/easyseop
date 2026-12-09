"""사진(/uploads) 은 요청마다 DB 연결을 잡지 않음 — 썸네일 동시 요청 시 풀 고갈 방지."""


def _reg(c, e):
    c.cookies.clear()
    c.post("/auth/register", data={"email": e, "password": "pw12345678", "password_confirm": "pw12345678"})


def test_many_thumbnails_use_cached_admin_ids(client, app_env, monkeypatch):
    from sqlalchemy import event
    from app import auth
    up = app_env["upload_dir"] / "1"
    up.mkdir(parents=True, exist_ok=True)
    (up / "a.jpg").write_bytes(b"\xff\xd8\xff")
    _reg(client, "boss@x.com")

    monkeypatch.setattr(auth, "_ADMIN_IDS_TTL", 30.0)
    auth.invalidate_admin_cache()
    n = {"q": 0}

    def _count(*a, **k):
        n["q"] += 1
    event.listen(app_env["engine"], "before_cursor_execute", _count)
    try:
        for _ in range(30):
            r = client.get("/uploads/1/a.jpg")
            assert r.status_code == 200
    finally:
        event.remove(app_env["engine"], "before_cursor_execute", _count)
    assert n["q"] <= 2   # 30장인데 DB 쿼리는 캐시 채울 때 1번


def test_uploads_still_protected(client, app_env):
    up = app_env["upload_dir"] / "1"
    up.mkdir(parents=True, exist_ok=True)
    (up / "a.jpg").write_bytes(b"\xff\xd8\xff")
    _reg(client, "boss@x.com"); _reg(client, "pending@x.com")   # 미승인으로 로그인 상태
    r = client.get("/uploads/1/a.jpg", follow_redirects=False)
    assert r.status_code == 303
    client.cookies.clear()
    r = client.get("/uploads/1/a.jpg", follow_redirects=False)
    assert r.status_code == 303


def test_demoted_admin_loses_photo_access_after_toggle(client, app_env, session, monkeypatch):
    from app import auth
    from app.auth import find_user_by_email
    up = app_env["upload_dir"] / "1"
    up.mkdir(parents=True, exist_ok=True)
    (up / "a.jpg").write_bytes(b"\xff\xd8\xff")
    _reg(client, "boss@x.com"); _reg(client, "m@x.com")
    client.cookies.clear()
    client.post("/auth/login", data={"email": "boss@x.com", "password": "pw12345678"})
    m = find_user_by_email(session, "m@x.com")
    client.post(f"/users/{m.id}/toggle-admin")   # 승격
    monkeypatch.setattr(auth, "_ADMIN_IDS_TTL", 30.0)
    client.post(f"/users/{m.id}/toggle-admin")   # 강등 → 캐시 무효화
    other = client.__class__(client.app)
    other.post("/auth/login", data={"email": "m@x.com", "password": "pw12345678"})
    r = other.get("/uploads/1/a.jpg", follow_redirects=False)
    assert r.status_code == 303
