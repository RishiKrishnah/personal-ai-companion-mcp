"""Storage adapter: Supabase Postgres in deployments, JSON only for local development.

Set COMPANION_SUPABASE_URL and COMPANION_SUPABASE_SERVICE_ROLE_KEY on Render to
activate Postgres. The service-role key stays server-side; every REST query is still
filtered by the authenticated Supabase user ID.
"""
from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

_LOCK = threading.RLock()
_TABLES = {"reminders": "reminders", "calls": "call_requests", "instructions": "assistant_instructions"}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _supabase_config() -> tuple[str, str] | None:
    url = os.getenv("COMPANION_SUPABASE_URL", "").rstrip("/")
    key = os.getenv("COMPANION_SUPABASE_SERVICE_ROLE_KEY", "")
    return (url, key) if url and key else None


def _request(method: str, table: str, *, params: dict[str, str] | None = None,
             payload: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    config = _supabase_config()
    if not config:
        raise RuntimeError("Supabase storage is not configured")
    base, key = config
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Prefer": "return=representation",
    }
    response = httpx.request(
        method, f"{base}/rest/v1/{table}", headers=headers,
        params=params, json=payload, timeout=15.0,
    )
    response.raise_for_status()
    if not response.content:
        return []
    data = response.json()
    return data if isinstance(data, list) else [data]


def _data_path() -> Path:
    return Path(os.getenv("COMPANION_DATA_FILE", "./data/mock_db.json")).expanduser().resolve()


def _empty_db() -> dict[str, Any]:
    return {
        "assistant": {"name": "Personal AI Companion", "status": "online", "mode": "mock", "last_seen_at": utc_now()},
        "reminders": [], "calls": [], "instructions": [],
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
        raise RuntimeError(f"Could not read local database at {path}: {exc}") from exc


def _write(data: dict[str, Any]) -> None:
    path = _data_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)


def using_supabase() -> bool:
    return _supabase_config() is not None


def read_collection(name: str, user_id: str = "local-development") -> list[dict[str, Any]]:
    if name not in _TABLES:
        raise ValueError(f"Unknown collection: {name}")
    if using_supabase():
        rows = _request("GET", _TABLES[name], params={
            "select": "*", "user_id": f"eq.{user_id}", "order": "created_at.desc",
        })
        return rows
    with _LOCK:
        return [item for item in _read().get(name, []) if item.get("user_id") == user_id]


def get_status() -> dict[str, Any]:
    return {
        "name": "Personal AI Companion",
        "status": "online",
        "mode": "supabase" if using_supabase() else "local-json",
        "storage": "supabase-postgres" if using_supabase() else "local-json-development",
        "last_seen_at": utc_now(),
    }


def add_item(collection: str, item: dict[str, Any], user_id: str = "local-development") -> dict[str, Any]:
    if not user_id:
        raise ValueError("user_id is required")
    if collection not in _TABLES:
        raise ValueError(f"Unknown collection: {collection}")
    record = {"id": str(uuid.uuid4()), "created_at": utc_now(), "user_id": user_id, **item}
    if using_supabase():
        rows = _request("POST", _TABLES[collection], payload=record)
        if not rows:
            raise RuntimeError("Supabase did not return the inserted record")
        return rows[0]
    with _LOCK:
        data = _read()
        data.setdefault(collection, []).append(record)
        _write(data)
        return record


def update_item(collection: str, item_id: str, updates: dict[str, Any],
                user_id: str = "local-development") -> dict[str, Any] | None:
    if collection not in _TABLES:
        raise ValueError(f"Unknown collection: {collection}")
    if using_supabase():
        rows = _request("PATCH", _TABLES[collection], params={
            "id": f"eq.{item_id}", "user_id": f"eq.{user_id}",
        }, payload=updates)
        return rows[0] if rows else None
    with _LOCK:
        data = _read()
        for item in data.setdefault(collection, []):
            if item.get("id") == item_id and item.get("user_id") == user_id:
                item.update(updates)
                _write(data)
                return item
        return None


def reset_store() -> None:
    """Used by tests only; refuses to wipe a configured remote database."""
    if using_supabase():
        raise RuntimeError("reset_store cannot reset a remote Supabase database")
    with _LOCK:
        _write(_empty_db())
