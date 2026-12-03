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


def test_htmx_error_is_swapped_into_page(client, boom_route):
    """hx-boost 요청 에러도 화면에 보이게 200 + HX-Retarget body."""
    c = _client_noraise()
    _reg(c, "boss@x.com")
    r = c.get("/__boom", headers={"HX-Request": "true"})
    assert r.status_code == 200
    assert r.headers.get("HX-Retarget") == "body"
    assert "테스트용 폭발" in r.text
    _reg(c, "other@x.com")
    r = c.get("/__boom", headers={"HX-Request": "true"})
    assert r.headers.get("HX-Retarget") == "body"
    assert "일시적인 오류" in r.text and "폭발" not in r.text


def test_error_alerts_owner_on_telegram(client, session, boom_route, monkeypatch):
    """미승인 사용자가 에러를 만나도 책임자에게 텔레그램 (쿨다운 내 중복 X)."""
    import time
    from app import main, notifications
    from app.auth import find_user_by_email
    sent = []
    monkeypatch.setattr(notifications, "telegram_enabled", lambda: True)
    monkeypatch.setattr(notifications, "send_telegram",
                        lambda chat, text: (sent.append((chat, text)), (True, ""))[1])
    main._ERROR_ALERT_LAST.clear()
    c = _client_noraise()
    _reg(c, "boss@x.com")
    boss = find_user_by_email(session, "boss@x.com")
    boss.telegram_chat_id = "111"
    session.add(boss); session.commit()
    _reg(c, "new@x.com")  # 미승인
    c.get("/__boom"); c.get("/__boom")
    errs = lambda: [x for x in sent if "서버 에러" in x[1]]  # noqa: E731
    for _ in range(50):
        if errs():
            break
        time.sleep(0.05)
    time.sleep(0.2)
    assert len(errs()) == 1
    chat, text = errs()[0]
    assert chat == "111"
    assert "/__boom" in text and "미승인" in text and "서버 상태" in text


def test_non_owner_sees_generic(client, boom_route):
    c = _client_noraise()
    _reg(c, "boss@x.com")
    _reg(c, "other@x.com")  # 승격 안 된 일반 계정
    r = c.get("/__boom")
    assert r.status_code == 500
    assert "폭발" not in r.text and "Traceback" not in r.text
    assert "일시적인 오류" in r.text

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
