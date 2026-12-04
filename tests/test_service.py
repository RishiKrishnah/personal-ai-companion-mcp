from datetime import datetime, timedelta, timezone

import pytest

from companion import service, store


@pytest.fixture(autouse=True)
def isolated_store(tmp_path, monkeypatch):
    db_path = tmp_path / "test_db.json"
    monkeypatch.setenv("COMPANION_DATA_FILE", str(db_path))
    store.reset_store()


def future_iso():
    return (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()


def test_status_is_mock_online():
    status = service.assistant_status()
    assert status["status"] == "online"
    assert status["mode"] == "local-json"
    assert status["storage"] == "local-json-development"


def test_create_and_list_reminder():
    result = service.create_reminder(
        "Submit project report", future_iso(), "Check PDF", user_id="user-a"
    )
    assert result["success"] is True
    reminders = service.list_reminders("pending", user_id="user-a")
    assert reminders["count"] == 1
    assert reminders["reminders"][0]["title"] == "Submit project report"


def test_reminders_are_isolated_between_users():
    service.create_reminder("Private reminder", future_iso(), user_id="user-a")
    assert service.list_reminders(user_id="user-b")["count"] == 0
    assert service.list_reminders(user_id="user-a")["count"] == 1


def test_call_request_is_only_mock():
    result = service.request_phone_call(
        future_iso(), "Test reminder call", "high", user_id="user-a"
    )
    assert result["call"]["status"] == "queued_mock"
    assert "No phone call was placed" in result["call"]["note"]


def test_instruction_is_stored_without_execution():
    result = service.send_assistant_instruction(
        "Prepare my morning briefing", user_id="user-a"
    )
    assert result["instruction"]["status"] == "received_mock"


def test_rejects_datetime_without_timezone():
    with pytest.raises(ValueError, match="timezone"):
        service.create_reminder("Bad time", "2026-12-05T09:00:00")


def test_rejects_invalid_priority():
    with pytest.raises(ValueError, match="priority"):
        service.send_assistant_instruction("Do a thing", "urgent")
