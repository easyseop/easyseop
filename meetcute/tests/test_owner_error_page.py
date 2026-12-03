"""500 에러 시 책임자에게만 원인 표시."""
import pytest


@pytest.fixture
def boom_route(client):
    from app.main import app

    @app.get("/__boom")
    def _boom():
        raise RuntimeError("테스트용 폭발")
    yield
    app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", "") != "/__boom"]


def _reg(c, e):
    c.cookies.clear()
    c.post("/auth/register", data={"email": e, "password": "pw12345678", "password_confirm": "pw12345678"})


def _client_noraise():
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app, raise_server_exceptions=False)


def test_owner_sees_error_detail(client, boom_route):
    c = _client_noraise()
    _reg(c, "boss@x.com")  # 첫 가입자 = 책임자
    r = c.get("/__boom")
    assert r.status_code == 500
    assert "RuntimeError: 테스트용 폭발" in r.text
    assert "Traceback" in r.text
    assert "서버 상태" in r.text and "디스크" in r.text


def test_owner_htmx_gets_full_reload(client, boom_route):
    c = _client_noraise()
    _reg(c, "boss@x.com")
    r = c.get("/__boom", headers={"HX-Request": "true"})
    assert r.status_code == 500
    assert r.headers.get("HX-Redirect", "").endswith("/__boom")


def test_non_owner_sees_generic(client, boom_route):
    c = _client_noraise()
    _reg(c, "boss@x.com")
    _reg(c, "other@x.com")  # 승격 안 된 일반 계정
    r = c.get("/__boom")
    assert r.status_code == 500
    assert "폭발" not in r.text and "Traceback" not in r.text

    c.cookies.clear()  # 비로그인
    r = c.get("/__boom")
    assert "폭발" not in r.text


def test_view_count_failure_does_not_break_detail(client, session, monkeypatch):
    """조회수 저장이 실패해도(DB 쓰기 불가) 상세 페이지는 200."""
    from app.auth import find_user_by_email
    from app.models import Gender, Person
    from sqlmodel import Session as _S

    _reg(client, "boss@x.com"); _reg(client, "b@x.com")
    client.cookies.clear()
    client.post("/auth/login", data={"email": "boss@x.com", "password": "pw12345678"})
    b = find_user_by_email(session, "b@x.com")
    client.post(f"/users/{b.id}/toggle-admin")
    session.expire_all()
    boss = find_user_by_email(session, "boss@x.com")
    p = Person(public_id="F-001", gender=Gender("F"), birth_year=95, height_cm=165,
               location="서울", owner_user_id=boss.id)
    session.add(p); session.commit(); session.refresh(p)

    client.cookies.clear()
    client.post("/auth/login", data={"email": "b@x.com", "password": "pw12345678"})
    real_commit = _S.commit

    def bad_commit(self):
        if any(isinstance(o, Person) for o in self.dirty):
            from sqlalchemy.exc import OperationalError
            raise OperationalError("UPDATE person", {}, Exception("unable to open database file"))
        return real_commit(self)

    monkeypatch.setattr(_S, "commit", bad_commit)
    r = client.get(f"/persons/{p.id}")
    assert r.status_code == 200
    assert "F-001" in r.text
