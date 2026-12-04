"""디스크 남은 공간 경고 알림."""
import pytest


@pytest.fixture(autouse=True)
def _state_file(tmp_path, monkeypatch):
    from app import disk_watch
    monkeypatch.setattr(disk_watch, "_STATE_FILE", tmp_path / "state.json")
    disk_watch._state.update(level="ok", last_sent=0.0, loaded=False)


@pytest.fixture
def dw(monkeypatch):
    from app import disk_watch
    free = {"gb": 50.0}
    monkeypatch.setattr(disk_watch, "free_gb", lambda path=None: (free["gb"], 245.0))
    sent = []
    run = lambda now: disk_watch.check_disk_and_alert(  # noqa: E731
        now=now, send=lambda c, t: sent.append((c, t)), chat_ids=["111"])
    return free, sent, run


def test_ok_sends_nothing(dw):
    free, sent, run = dw
    assert run(0) is None
    assert sent == []


def test_warn_then_cooldown_then_repeat(dw):
    free, sent, run = dw
    free["gb"] = 3.0
    assert run(1000) == "warn"
    assert "디스크 공간 부족" in sent[-1][1] and "3.00 GB" in sent[-1][1]
    assert run(1000 + 600) is None            # 10분 뒤 — 쿨다운
    assert run(1000 + 6 * 3600) == "warn"     # 6시간 뒤 다시
    assert len(sent) == 2


def test_escalate_to_critical_immediately(dw):
    free, sent, run = dw
    free["gb"] = 3.0
    run(1000)
    free["gb"] = 0.5
    assert run(1600) == "critical"            # 레벨 상승은 쿨다운 무시
    assert "꽉 참" in sent[-1][1]
    assert run(2200) is None                  # 위험 쿨다운 1시간
    assert run(1600 + 3600) == "critical"


def test_recovery_message_once(dw):
    free, sent, run = dw
    free["gb"] = 0.5
    run(1000)
    free["gb"] = 30.0
    assert run(1600) == "ok"
    assert "회복" in sent[-1][1]
    assert run(2200) is None


def test_no_owner_chat_ids_retries_later(monkeypatch):
    from app import disk_watch
    monkeypatch.setattr(disk_watch, "free_gb", lambda path=None: (2.0, 245.0))
    sent = []
    assert disk_watch.check_disk_and_alert(now=1000, send=lambda c, t: sent.append(c), chat_ids=[]) is None
    # 텔레그램 등록 후엔 쿨다운 무관하게 발송됨 (이전에 실제로 못 보냈으니)
    assert disk_watch.check_disk_and_alert(now=1600, send=lambda c, t: sent.append(c), chat_ids=["111"]) == "warn"


def test_restart_does_not_resend_within_cooldown(dw):
    """서버 재시작(메모리 초기화) 후에도 쿨다운 유지 — 코드 업데이트마다 알림 X."""
    from app import disk_watch
    free, sent, run = dw
    free["gb"] = 4.1
    assert run(1000) == "warn"
    disk_watch._state.update(level="ok", last_sent=0.0, loaded=False)  # 재시작 흉내
    assert run(1000 + 600) is None
    assert run(1000 + 6 * 3600) == "warn"
    assert len(sent) == 2
