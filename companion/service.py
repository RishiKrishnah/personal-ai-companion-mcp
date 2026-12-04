"""Business logic, kept separate from the MCP transport adapter."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from . import store


def _parse_iso_datetime(value: str, field_name: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(
            f"{field_name} must be an ISO-8601 datetime, e.g. 2026-12-05T09:00:00+05:30"
        ) from exc
    if parsed.tzinfo is None:
        raise ValueError(f"{field_name} must include a timezone offset, e.g. +05:30 or Z")
    return parsed


def assistant_status() -> dict[str, Any]:
    return store.get_status()


def create_reminder(
    title: str, due_at: str, notes: str = "", user_id: str = "local-development"
) -> dict[str, Any]:
    if not title.strip():
        raise ValueError("title cannot be empty")
    due = _parse_iso_datetime(due_at, "due_at")
    reminder = store.add_item("reminders", {
        "title": title.strip(),
        "due_at": due.isoformat(),
        "notes": notes.strip(),
        "status": "pending",
        "mode": "mock",
    }, user_id=user_id)
    return {"success": True, "message": "Mock reminder created.", "reminder": reminder}


def list_reminders(
    status: str = "all", user_id: str = "local-development"
) -> dict[str, Any]:
    allowed = {"all", "pending", "completed", "cancelled"}
    if status not in allowed:
        raise ValueError(f"status must be one of: {', '.join(sorted(allowed))}")
    reminders = store.read_collection("reminders", user_id=user_id)
    if status != "all":
        reminders = [r for r in reminders if r.get("status") == status]
    reminders.sort(key=lambda r: r.get("due_at", ""))
    return {"count": len(reminders), "reminders": reminders}


def request_phone_call(
    scheduled_for: str,
    reason: str,
    urgency: str = "normal",
    user_id: str = "local-development",
) -> dict[str, Any]:
    scheduled = _parse_iso_datetime(scheduled_for, "scheduled_for")
    if not reason.strip():
        raise ValueError("reason cannot be empty")
    if urgency not in {"low", "normal", "high"}:
        raise ValueError("urgency must be low, normal, or high")
    call = store.add_item("calls", {
        "scheduled_for": scheduled.isoformat(),
        "reason": reason.strip(),
        "urgency": urgency,
        "status": "queued_mock",
        "mode": "mock",
        "note": "No phone call was placed. This prototype only records a mock call request.",
    }, user_id=user_id)
    return {
        "success": True,
        "message": "Mock call request queued. No real call was placed.",
        "call": call,
    }


def get_recent_calls(
    limit: int = 10, user_id: str = "local-development"
) -> dict[str, Any]:
    if not 1 <= limit <= 50:
        raise ValueError("limit must be between 1 and 50")
    calls = store.read_collection("calls", user_id=user_id)
    calls.sort(key=lambda c: c.get("created_at", ""), reverse=True)
    return {"count": min(len(calls), limit), "calls": calls[:limit]}


def send_assistant_instruction(
    instruction: str,
    priority: str = "normal",
    user_id: str = "local-development",
) -> dict[str, Any]:
    if not instruction.strip():
        raise ValueError("instruction cannot be empty")
    if priority not in {"low", "normal", "high"}:
        raise ValueError("priority must be low, normal, or high")
    record = store.add_item("instructions", {
        "instruction": instruction.strip(),
        "priority": priority,
        "status": "received_mock",
        "mode": "mock",
        "note": "Stored for demonstration only; no external action was performed.",
    }, user_id=user_id)
    return {
        "success": True,
        "message": "Instruction stored in the mock system. No external action was performed.",
        "instruction": record,
    }
