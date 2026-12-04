"""Tiny JSON-backed store with per-user collection isolation for the prototype.

This is not a durable production database. Render's ephemeral filesystem can lose data
on restart or redeploy; migrate to Supabase Postgres before relying on persistence.
"""
from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_LOCK = threading.RLock()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _data_path() -> Path:
    configured = os.getenv("COMPANION_DATA_FILE", "./data/mock_db.json")
    return Path(configured).expanduser().resolve()


def _empty_db() -> dict[str, Any]:
    return {
        "assistant": {
            "name": "Personal AI Companion",
            "status": "online",
            "mode": "mock",
            "last_seen_at": utc_now(),
        },
        "reminders": [],
        "calls": [],
        "instructions": [],
    }


def _read() -> dict[str, Any]:
    path = _data_path()
    if not path.exists() or path.stat().st_size == 0:
        path.parent.mkdir(parents=True, exist_ok=True)
        data = _empty_db()
        _write(data)
        return data
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise RuntimeError(f"Could not read mock database at {path}: {exc}") from exc


def _write(data: dict[str, Any]) -> None:
    path = _data_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)


def read_collection(name: str, user_id: str = "local-development") -> list[dict[str, Any]]:
    with _LOCK:
        # Legacy records without an owner are deliberately not exposed to authenticated users.
        return [
            item for item in _read().get(name, [])
            if item.get("user_id") == user_id
        ]


def get_status() -> dict[str, Any]:
    with _LOCK:
        return _read()["assistant"]


def add_item(
    collection: str, item: dict[str, Any], user_id: str = "local-development"
) -> dict[str, Any]:
    if not user_id:
        raise ValueError("user_id is required")
    with _LOCK:
        data = _read()
        item = {
            "id": str(uuid.uuid4()),
            "created_at": utc_now(),
            "user_id": user_id,
            **item,
        }
        data.setdefault(collection, []).append(item)
        _write(data)
        return item


def update_item(
    collection: str, item_id: str, updates: dict[str, Any], user_id: str = "local-development"
) -> dict[str, Any] | None:
    with _LOCK:
        data = _read()
        for item in data.setdefault(collection, []):
            if item.get("id") == item_id and item.get("user_id") == user_id:
                item.update(updates)
                _write(data)
                return item
        return None


def reset_store() -> None:
    """Used by tests only."""
    with _LOCK:
        _write(_empty_db())
