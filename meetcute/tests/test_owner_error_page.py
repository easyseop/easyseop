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
