"""Standalone secure admin API/dashboard for Personal AI Companion.

Run as a separate Render web service from the MCP server:
  uvicorn admin_server:app --host 0.0.0.0 --port $PORT
Only UUIDs listed in COMPANION_ADMIN_USER_IDS may use /api/admin/*.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx
import jwt
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from jwt import PyJWKClient
from pydantic import BaseModel, Field

SUPABASE_URL = os.getenv("COMPANION_SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.getenv("COMPANION_SUPABASE_SERVICE_ROLE_KEY", "")
SUPABASE_ISSUER = os.getenv("COMPANION_SUPABASE_ISSUER", f"{SUPABASE_URL}/auth/v1").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.getenv("COMPANION_SUPABASE_PUBLISHABLE_KEY", "")
ADMIN_IDS = {v.strip() for v in os.getenv("COMPANION_ADMIN_USER_IDS", "").split(",") if v.strip()}
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

_fcm_credentials = None
_fcm_project_id = None


def _get_fcm_access_token() -> tuple[str, str]:
    """Load Firebase Admin credentials from Render and return (project_id, OAuth token)."""
    global _fcm_credentials, _fcm_project_id
    raw = os.getenv("FCM_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        raise RuntimeError("FCM_SERVICE_ACCOUNT_JSON is not configured")
    try:
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request

        info = json.loads(raw)
        if not isinstance(info, dict) or info.get("type") != "service_account":
            raise ValueError("Expected a Firebase service-account JSON object")
        if _fcm_credentials is None:
            _fcm_credentials = service_account.Credentials.from_service_account_info(
                info,
                scopes=["https://www.googleapis.com/auth/firebase.messaging"],
            )
            _fcm_project_id = info.get("project_id")
        if not _fcm_project_id:
            raise ValueError("Service account is missing project_id")
        if not _fcm_credentials.valid:
            _fcm_credentials.refresh(Request())
        return _fcm_project_id, _fcm_credentials.token
    except Exception as exc:
        raise RuntimeError(f"Firebase Admin credential setup failed: {exc}") from exc


def _send_fcm_voice_call_push(
    token: str, session_id: str, title: str, mode: str
) -> dict[str, Any]:
    """Send a high-priority data+notification message through FCM HTTP v1."""
    try:
        project_id, access_token = _get_fcm_access_token()
        is_automatic = mode in {"automatic", "both"}
        message = {
            "message": {
                "token": token,
                "notification": {
                    "title": "Incoming companion call" if is_automatic else "Reminder from your companion",
                    "body": title if is_automatic else f"Tap Call to talk about: {title}",
                },
                "data": {
                    "type": "voice_call",
                    "session_id": str(session_id),
                    "incoming_mode": str(mode),
                },
                "android": {
                    "priority": "HIGH",
                    "notification": {
                        "channel_id": "deadline-alerts",
                        "sound": "default",
                    },
                },
            }
        }
        response = httpx.post(
            f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send",
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
            },
            json=message,
            timeout=20,
        )
        if response.is_error:
            # Preserve Google's structured FCM error (e.g. SENDER_ID_MISMATCH,
            # UNREGISTERED, PERMISSION_DENIED) for the admin test diagnostics.
            try:
                error_body = response.json()
                google_error = error_body.get("error", {})
                error_code = google_error.get("status") or str(response.status_code)
                error_message = google_error.get("message") or response.text
                error_details = google_error.get("details") or []
                detail_text = "; ".join(
                    str(item.get("errorCode") or item.get("@type") or "")
                    for item in error_details if isinstance(item, dict)
                )
                reason = f"{error_code}: {error_message}"
                if detail_text:
                    reason += f" ({detail_text})"
                token_invalid = (
                    error_code == "UNREGISTERED"
                    or "NOTREGISTERED" in detail_text.upper()
                    or "NOT REGISTERED" in error_message.upper()
                )
                if token_invalid:
                    # Retire dead FCM registrations so future sends do not keep
                    # targeting a token Firebase has permanently invalidated.
                    try:
                        db(
                            "PATCH",
                            "companion_devices",
                            params={"fcm_token": f"eq.{token}", "active": "eq.true"},
                            payload={"active": False},
                            prefer="return=minimal",
                        )
                    except Exception:
                        pass
            except Exception:
                reason = f"HTTP {response.status_code}: {response.text}"
                token_invalid = False
            return {
                "status": "failed",
                "provider": "fcm",
                "http_status": response.status_code,
                "error": reason[:700],
                "token_invalid": token_invalid,
            }
        return {
            "status": "sent",
            "provider": "fcm",
            "message": response.json().get("name"),
        }
    except Exception as exc:
        return {"status": "failed", "provider": "fcm", "error": str(exc)[:700]}


_jwks = (
    PyJWKClient(f"{SUPABASE_ISSUER}/.well-known/jwks.json", cache_keys=True, lifespan=300)
    if SUPABASE_ISSUER
    else None
)

app = FastAPI(title="Personal AI Companion Admin API", version="1.0.0")

@app.get("/api/version")
def api_version():
    """Public deployment diagnostic; exposes no secrets or user data."""
    return {
        "service": "personal-ai-companion-admin-api",
        "git_commit": os.getenv("RENDER_GIT_COMMIT", "unknown"),
        "token_endpoint_revision": "bidiGenerateContentSetup-fieldMask-v1",
    }

WEB_DIR = Path(__file__).parent / "admin"
app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets", check_dir=False), name="assets")


def require_config() -> None:
    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY or not _jwks:
        raise HTTPException(
            503, "Admin API is not configured. Set Supabase server credentials and issuer."
        )


async def authenticated_user(authorization: str | None = Header(default=None)) -> dict[str, str]:
    require_config()
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in required")
    token = authorization[7:]
    try:
        key = _jwks.get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            issuer=SUPABASE_ISSUER,
            leeway=30,
            options={"require": ["exp", "iat", "sub", "iss", "aud"]},
        )
        user_id = str(UUID(claims["sub"]))
    except Exception:
        raise HTTPException(401, "Invalid or expired Supabase session")
    return {"user_id": user_id}


async def current_admin(user=Depends(authenticated_user)) -> dict[str, str]:
    if user["user_id"] not in ADMIN_IDS:
        raise HTTPException(403, "This account is not an authorized administrator")
    return user


@app.get("/api/admin/diagnostics/fcm")
def fcm_diagnostic(admin=Depends(current_admin)):
    """Verify configured Firebase service-account credentials without exposing secrets."""
    if not os.getenv("FCM_SERVICE_ACCOUNT_JSON", "").strip():
        return {
            "configured": False,
            "authenticated": False,
            "message": "FCM_SERVICE_ACCOUNT_JSON is not configured",
        }
    try:
        project_id, access_token = _get_fcm_access_token()
        return {
            "configured": True,
            "authenticated": bool(access_token),
            "project_id": project_id,
            "message": "Firebase service-account credentials loaded and OAuth token obtained",
            "note": "This verifies Google OAuth authentication, not end-to-end FCM delivery or Android receipt.",
        }
    except Exception:
        # Do not return exception text: credential/parser errors may contain sensitive context.
        return {
            "configured": True,
            "authenticated": False,
            "message": "Firebase credentials could not be validated. Check the Render environment variable and service-account permissions.",
        }



class DeviceRegistration(BaseModel):
    # Preserve Expo compatibility while accepting native FCM registration.
    expo_push_token: str | None = Field(default=None, min_length=10, max_length=512)
    fcm_token: str | None = Field(default=None, min_length=10, max_length=4096)
    device_name: str = Field(default="Android device", max_length=120)
    platform: str = Field(default="android", max_length=30)
    notifications_enabled: bool = True


@app.post("/api/device/register")
def register_device(body: DeviceRegistration, user=Depends(authenticated_user)):
    if not body.expo_push_token and not body.fcm_token:
        raise HTTPException(422, "At least one push token (expo_push_token or fcm_token) is required")
    # Native Android builds no longer use Expo Notifications. Retire any old
    # Expo-only Android tokens so they cannot make a failed FCM test look successful.
    if body.fcm_token and body.platform.lower() == "android":
        db(
            "PATCH",
            "companion_devices",
            params={
                "user_id": f"eq.{user['user_id']}",
                "platform": "eq.android",
                "active": "eq.true",
                "expo_push_token": "not.is.null",
                "fcm_token": "is.null",
            },
            payload={"active": False},
            prefer="return=minimal",
        )

    payload = {
        **body.model_dump(exclude_none=True),
        "user_id": user["user_id"],
        "active": True,
        "last_seen_at": datetime.now(timezone.utc).isoformat(),
    }
    # FCM-only Android devices and legacy Expo devices use separate unique keys.
    conflict_target = "user_id,expo_push_token" if body.expo_push_token else "user_id,fcm_token"
    rows = db(
        "POST",
        "companion_devices",
        params={"on_conflict": conflict_target},
        payload=payload,
        prefer="resolution=merge-duplicates,return=representation",
    )
    return {"item": rows[0] if rows else None}


def db(
    method: str,
    table: str,
    *,
    params: dict[str, str] | None = None,
    payload: Any = None,
    prefer: str = "return=representation",
) -> list[dict[str, Any]]:
    require_config()
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Prefer": prefer,
    }
    try:
        r = httpx.request(
            method,
            f"{SUPABASE_URL}/rest/v1/{table}",
            headers=headers,
            params=params,
            json=payload,
            timeout=20,
        )
        r.raise_for_status()
        return r.json() if r.content else []
    except httpx.HTTPStatusError as exc:
        raise HTTPException(502, f"Database request failed ({exc.response.status_code})")
    except httpx.HTTPError:
        raise HTTPException(502, "Database service is temporarily unavailable")


def audit(
    admin_id: str,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    db(
        "POST",
        "activity_logs",
        payload={
            "actor_user_id": admin_id,
            "action": action,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "details": details or {},
        },
    )


class ReminderInput(BaseModel):
    user_id: str
    title: str = Field(min_length=1, max_length=200)
    notes: str = ""
    due_at: datetime
    status: str = "pending"


class ReminderPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = None
    due_at: datetime | None = None
    status: str | None = None


class SettingsInput(BaseModel):
    user_id: str
    enabled: bool = True
    lead_minutes: int = Field(default=15, ge=0, le=1440)
    repeat_minutes: int = Field(default=5, ge=1, le=1440)
    repeat_until_minutes: int = Field(default=60, ge=0, le=10080)
    sound_enabled: bool = True
    vibration_enabled: bool = True


class CallPatch(BaseModel):
    status: str = Field(min_length=2, max_length=40)


class DispatchInput(BaseModel):
    reminder_id: str


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "personal-ai-companion-admin",
        "configured": bool(SUPABASE_URL and SUPABASE_SERVICE_KEY and ADMIN_IDS),
    }


@app.get("/config.js")
def frontend_config():
    # Publishable key only; never expose the service-role key.
    payload = {"supabaseUrl": SUPABASE_URL, "supabasePublishableKey": SUPABASE_PUBLISHABLE_KEY}
    return Response(
        "window.PAC_CONFIG = " + json.dumps(payload) + ";", media_type="application/javascript"
    )


@app.get("/")
def dashboard():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/api/admin/overview")
def overview(admin=Depends(current_admin)):
    reminders = db(
        "GET",
        "reminders",
        params={"select": "id,status,due_at", "order": "created_at.desc", "limit": "500"},
    )
    calls = db(
        "GET",
        "call_requests",
        params={"select": "id,status,mode,created_at", "order": "created_at.desc", "limit": "200"},
    )
    devices = db(
        "GET",
        "companion_devices",
        params={"select": "id,platform,last_seen_at,notifications_enabled"},
    )
    deliveries = db(
        "GET",
        "push_deliveries",
        params={"select": "id,status,created_at", "order": "created_at.desc", "limit": "200"},
    )
    return {
        "reminders_total": len(reminders),
        "reminders_pending": sum(x["status"] == "pending" for x in reminders),
        "calls_total": len(calls),
        "devices_total": len(devices),
        "push_sent": sum(x["status"] == "sent" for x in deliveries),
        "push_failed": sum(x["status"] == "failed" for x in deliveries),
    }


@app.get("/api/admin/reminders")
def reminders(status: str = "all", user_id: str | None = None, admin=Depends(current_admin)):
    params = {"select": "*", "order": "due_at.asc", "limit": "500"}
    if status != "all":
        params["status"] = f"eq.{status}"
    if user_id:
        params["user_id"] = f"eq.{user_id}"
    return {"items": db("GET", "reminders", params=params)}


@app.post("/api/admin/reminders")
def create_reminder(body: ReminderInput, admin=Depends(current_admin)):
    if body.status not in {"pending", "completed", "cancelled"}:
        raise HTTPException(422, "Invalid reminder status")
    record = body.model_dump(mode="json")
    rows = db("POST", "reminders", payload=record)
    if rows:
        audit(
            admin["user_id"],
            "reminder.created",
            "reminder",
            rows[0]["id"],
            {"user_id": body.user_id},
        )
    return {"item": rows[0] if rows else None}


@app.patch("/api/admin/reminders/{reminder_id}")
def update_reminder(reminder_id: str, body: ReminderPatch, admin=Depends(current_admin)):
    updates = body.model_dump(exclude_unset=True, mode="json")
    if "status" in updates and updates["status"] not in {"pending", "completed", "cancelled"}:
        raise HTTPException(422, "Invalid reminder status")
    if updates.get("status") == "completed":
        updates["completed_at"] = datetime.now(timezone.utc).isoformat()
    rows = db("PATCH", "reminders", params={"id": f"eq.{reminder_id}"}, payload=updates)
    if not rows:
        raise HTTPException(404, "Reminder not found")
    audit(admin["user_id"], "reminder.updated", "reminder", reminder_id, updates)
    return {"item": rows[0]}


@app.get("/api/admin/settings")
def get_settings(user_id: str, admin=Depends(current_admin)):
    rows = db(
        "GET",
        "notification_settings",
        params={"select": "*", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    return {
        "item": rows[0]
        if rows
        else {
            "user_id": user_id,
            "enabled": True,
            "lead_minutes": 15,
            "repeat_minutes": 5,
            "repeat_until_minutes": 60,
            "sound_enabled": True,
            "vibration_enabled": True,
        }
    }


@app.put("/api/admin/settings")
def put_settings(body: SettingsInput, admin=Depends(current_admin)):
    payload = body.model_dump()
    rows = db(
        "POST",
        "notification_settings",
        params={"on_conflict": "user_id"},
        payload=payload,
        prefer="resolution=merge-duplicates,return=representation",
    )
    audit(
        admin["user_id"],
        "notification_settings.updated",
        "notification_settings",
        body.user_id,
        {k: v for k, v in payload.items() if k != "user_id"},
    )
    return {"item": rows[0] if rows else payload}


@app.get("/api/admin/calls")
def calls(admin=Depends(current_admin)):
    return {
        "items": db(
            "GET",
            "call_requests",
            params={"select": "*", "order": "created_at.desc", "limit": "500"},
        )
    }


@app.patch("/api/admin/calls/{call_id}")
def update_call(call_id: str, body: CallPatch, admin=Depends(current_admin)):
    allowed = {"queued_mock", "reviewed", "cancelled", "completed_mock", "failed"}
    if body.status not in allowed:
        raise HTTPException(422, "Unsupported call request status")
    rows = db(
        "PATCH", "call_requests", params={"id": f"eq.{call_id}"}, payload={"status": body.status}
    )
    if not rows:
        raise HTTPException(404, "Call request not found")
    audit(
        admin["user_id"],
        "call_request.status_changed",
        "call_request",
        call_id,
        {"status": body.status},
    )
    return {"item": rows[0], "note": "Call requests remain mock records; no phone call is placed."}


@app.get("/api/admin/devices")
def devices(admin=Depends(current_admin)):
    return {
        "items": db(
            "GET",
            "companion_devices",
            params={"select": "*", "order": "last_seen_at.desc", "limit": "500"},
        )
    }


@app.patch("/api/admin/devices/{device_id}")
def update_device(device_id: str, enabled: bool, admin=Depends(current_admin)):
    rows = db(
        "PATCH", "companion_devices", params={"id": f"eq.{device_id}"}, payload={"active": enabled}
    )
    if not rows:
        raise HTTPException(404, "Device not found")
    audit(admin["user_id"], "device.active_changed", "device", device_id, {"active": enabled})
    return {"item": rows[0]}


@app.get("/api/admin/activity")
def activity(limit: int = 100, admin=Depends(current_admin)):
    limit = max(1, min(limit, 500))
    return {
        "items": db(
            "GET",
            "activity_logs",
            params={"select": "*", "order": "created_at.desc", "limit": str(limit)},
        )
    }


def send_expo_message(token: str, title: str, body: str, data: dict[str, Any]) -> dict[str, Any]:
    try:
        r = httpx.post(
            EXPO_PUSH_URL,
            json={
                "to": token,
                "title": title,
                "body": body,
                "data": data,
                "sound": "default",
                "priority": "high",
            },
            timeout=20,
        )
        r.raise_for_status()
        result = r.json().get("data", {})
        if result.get("status") == "ok":
            return {"status": "sent", "ticket": result}
        return {
            "status": "failed",
            "error": result.get("message", "Expo rejected the notification"),
        }
    except Exception as exc:
        return {"status": "failed", "error": str(exc)[:500]}


@app.post("/api/admin/dispatch")
def dispatch(body: DispatchInput, admin=Depends(current_admin)):
    rows = db(
        "GET", "reminders", params={"select": "*", "id": f"eq.{body.reminder_id}", "limit": "1"}
    )
    if not rows:
        raise HTTPException(404, "Reminder not found")
    reminder = rows[0]
    if reminder.get("status") != "pending":
        raise HTTPException(409, "Only pending reminders can be dispatched")
    settings_rows = db(
        "GET",
        "notification_settings",
        params={"select": "*", "user_id": f"eq.{reminder['user_id']}", "limit": "1"},
    )
    settings = settings_rows[0] if settings_rows else {"enabled": True}
    if not settings.get("enabled", True):
        raise HTTPException(409, "Notifications are disabled for this user")
    devices = db(
        "GET",
        "companion_devices",
        params={
            "select": "*",
            "user_id": f"eq.{reminder['user_id']}",
            "active": "eq.true",
            "notifications_enabled": "eq.true",
        },
    )
    outcomes = []
    for device in devices:
        token = device.get("expo_push_token")
        if not token:
            continue
        result = send_expo_message(
            token,
            "Reminder alert",
            reminder["title"],
            {"type": "reminder", "reminder_id": reminder["id"]},
        )
        record = {
            "user_id": reminder["user_id"],
            "device_id": device["id"],
            "reminder_id": reminder["id"],
            "status": result["status"],
            "provider": "expo",
            "provider_response": result,
        }
        db("POST", "push_deliveries", payload=record)
        outcomes.append(result)
    audit(
        admin["user_id"], "push.dispatched", "reminder", reminder["id"], {"devices": len(outcomes)}
    )
    return {
        "attempted": len(outcomes),
        "results": outcomes,
        "note": "Push dispatch uses registered Expo tokens. A successful Expo ticket is not proof the device displayed the notification.",
    }


@app.post("/api/admin/dispatch/due")
def dispatch_due(admin=Depends(current_admin)):
    now = datetime.now(timezone.utc).isoformat()
    rows = db(
        "GET",
        "reminders",
        params={
            "select": "id,user_id,title,due_at,status",
            "status": "eq.pending",
            "due_at": f"lte.{now}",
            "limit": "100",
        },
    )
    results = []
    for reminder in rows:
        try:
            result = dispatch(DispatchInput(reminder_id=reminder["id"]), admin)
            results.append({"reminder_id": reminder["id"], **result})
        except HTTPException as exc:
            results.append({"reminder_id": reminder["id"], "error": exc.detail})
    audit(
        admin["user_id"], "push.due_batch_dispatched", "push", details={"processed": len(results)}
    )
    return {"processed": len(results), "results": results}


@app.post("/api/internal/dispatch/due")
def scheduled_dispatch_due(x_dispatch_secret: str | None = Header(default=None)):
    # Render Cron can call this endpoint without storing a short-lived user JWT.
    expected = os.getenv("COMPANION_DISPATCH_SECRET", "")
    if (
        not expected
        or not x_dispatch_secret
        or not __import__("hmac").compare_digest(x_dispatch_secret, expected)
    ):
        raise HTTPException(401, "Invalid dispatch secret")
    now = datetime.now(timezone.utc).isoformat()
    rows = db(
        "GET",
        "reminders",
        params={
            "select": "id,user_id,title,due_at,status",
            "status": "eq.pending",
            "due_at": f"lte.{now}",
            "limit": "100",
        },
    )
    results = []
    for reminder in rows:
        try:
            result = dispatch(DispatchInput(reminder_id=reminder["id"]), {"user_id": None})
            results.append({"reminder_id": reminder["id"], **result})
        except HTTPException as exc:
            results.append({"reminder_id": reminder["id"], "error": exc.detail})
    audit(None, "push.cron_batch_dispatched", "push", details={"processed": len(results)})
    return {"processed": len(results), "results": results}


@app.get("/api/admin/push-deliveries")
def push_deliveries(limit: int = 100, admin=Depends(current_admin)):
    limit = max(1, min(limit, 500))
    return {
        "items": db(
            "GET",
            "push_deliveries",
            params={"select": "*", "order": "created_at.desc", "limit": str(limit)},
        )
    }


# ---- In-app voice calling (Gemini Live WebSocket; no telephone numbers or PSTN) ----


class VoicePreferencesInput(BaseModel):
    enabled: bool = False
    incoming_mode: str = Field(default="both", pattern="^(automatic|notification|both)$")
    quiet_hours_start: str | None = Field(default=None, pattern="^([01]\\d|2[0-3]):[0-5]\\d$")
    quiet_hours_end: str | None = Field(default=None, pattern="^([01]\\d|2[0-3]):[0-5]\\d$")
    timezone: str = Field(default="Asia/Kolkata", min_length=1, max_length=80)
    max_calls_per_day: int = Field(default=5, ge=0, le=30)


class VoiceSessionResponse(BaseModel):
    status: str = Field(pattern="^(accepted|declined)$")


def _voice_session_for_user(session_id: str, user_id: str) -> dict[str, Any]:
    rows = db(
        "GET",
        "voice_call_sessions",
        params={"select": "*", "id": f"eq.{session_id}", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    if not rows:
        raise HTTPException(404, "Voice call session not found")
    return rows[0]


@app.get("/api/voice/preferences")
def get_voice_preferences(user=Depends(authenticated_user)):
    rows = db(
        "GET",
        "voice_call_preferences",
        params={"select": "*", "user_id": f"eq.{user['user_id']}", "limit": "1"},
    )
    return {
        "item": rows[0]
        if rows
        else {
            "user_id": user["user_id"],
            "enabled": False,
            "incoming_mode": "both",
            "quiet_hours_start": None,
            "quiet_hours_end": None,
            "timezone": "Asia/Kolkata",
            "max_calls_per_day": 5,
        }
    }


@app.put("/api/voice/preferences")
def put_voice_preferences(body: VoicePreferencesInput, user=Depends(authenticated_user)):
    payload = {
        **body.model_dump(),
        "user_id": user["user_id"],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    rows = db(
        "POST",
        "voice_call_preferences",
        params={"on_conflict": "user_id"},
        payload=payload,
        prefer="resolution=merge-duplicates,return=representation",
    )
    return {"item": rows[0] if rows else payload}


@app.get("/api/voice/sessions")
def list_voice_sessions(limit: int = 20, user=Depends(authenticated_user)):
    limit = max(1, min(limit, 50))
    rows = db(
        "GET",
        "voice_call_sessions",
        params={
            "select": "id,reminder_id,status,initiation_mode,title,created_at,ringing_at,accepted_at,ended_at,end_reason,duration_seconds,summary",
            "user_id": f"eq.{user['user_id']}",
            "order": "created_at.desc",
            "limit": str(limit),
        },
    )
    return {"items": rows}


@app.post("/api/voice/sessions/{session_id}/respond")
def respond_to_voice_call(
    session_id: str, body: VoiceSessionResponse, user=Depends(authenticated_user)
):
    session = _voice_session_for_user(session_id, user["user_id"])
    if session["status"] != "ringing":
        raise HTTPException(409, "This call is no longer ringing")
    now = datetime.now(timezone.utc).isoformat()
    updates = {
        "status": body.status,
        "end_reason": "user_declined" if body.status == "declined" else None,
    }
    if body.status == "accepted":
        updates["accepted_at"] = now
    else:
        updates["ended_at"] = now
    rows = db(
        "PATCH",
        "voice_call_sessions",
        params={
            "id": f"eq.{session_id}",
            "user_id": f"eq.{user['user_id']}",
            "status": "eq.ringing",
        },
        payload=updates,
    )
    if not rows:
        raise HTTPException(409, "Call state changed; refresh and try again")
    db(
        "POST",
        "voice_call_events",
        payload={"session_id": session_id, "user_id": user["user_id"], "event": body.status},
    )
    return {"item": rows[0]}


@app.post("/api/voice/sessions/{session_id}/live-credential")
def create_gemini_live_credential(session_id: str, voice_name: str = "Aoede", user=Depends(authenticated_user)):
    """Mint a one-use Gemini Live API ephemeral token for an accepted in-app call."""
    session = _voice_session_for_user(session_id, user["user_id"])
    if session["status"] != "accepted":
        raise HTTPException(409, "Accept the incoming call before connecting audio")
    api_key = os.getenv("GEMINI_API_KEY", "")
    if not api_key:
        raise HTTPException(
            503, "Gemini Live is not configured on the server (GEMINI_API_KEY missing)"
        )

    model = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
    allowed_voices = {"Aoede", "Kore", "Puck", "Charon", "Fenrir"}
    if voice_name not in allowed_voices:
        raise HTTPException(400, "Unsupported Gemini Live voice name")
    instructions = (
        "You are Personal AI Companion, speaking on an in-app reminder call. "
        "Start by briefly identifying yourself and explaining the reminder. "
        "Let the user interrupt you naturally. Ask what they want to do. "
        "The user may ask you to complete or postpone this reminder, or create another reminder. "
        "Never claim an action was completed unless the trusted app backend confirms it. "
        "Do not invent reminder details. Keep responses concise and conversational. "
        "Finish each response completely; do not stop merely because the user makes a brief sound, breathes, or pauses. "
        "This call is configured not to interrupt your generated speech when microphone activity is detected. "
        "This is a private in-app internet call, not a telephone call."
        + f" Current reminder: {session['title']}."
    )
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(minutes=5)).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    # Gemini Developer API v1alpha CreateAuthToken accepts the Live setup
    # through bidiGenerateContentSetup. The SDK maps liveConnectConstraints
    # into this wire shape and maps lockAdditionalFields to fieldMask.
    token_payload = {
        "uses": 1,
        "expireTime": expires,
        "bidiGenerateContentSetup": {
            "model": f"models/{model}",
            "generationConfig": {"responseModalities": ["AUDIO"]},
            "systemInstruction": {"parts": [{"text": instructions}]},
        },
        "fieldMask": "model,generationConfig.responseModalities,systemInstruction",
    }

    try:
        response = httpx.post(
            "https://generativelanguage.googleapis.com/v1alpha/auth_tokens",
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
            json=token_payload,
            timeout=20,
        )
        response.raise_for_status()
        token_result = response.json()
    except httpx.HTTPStatusError as exc:
        detail = "Gemini Live token provisioning failed"
        try:
            detail += f" ({exc.response.status_code}): {exc.response.text[:500]}"
        except Exception:
            detail += f" ({exc.response.status_code})"
        raise HTTPException(502, detail)
    except httpx.HTTPError:
        raise HTTPException(502, "Gemini Live is temporarily unavailable")

    token_name = token_result.get("name")
    if not token_name:
        raise HTTPException(502, "Gemini Live did not return an ephemeral token")
    db(
        "PATCH",
        "voice_call_sessions",
        params={"id": f"eq.{session_id}", "user_id": f"eq.{user['user_id']}"},
        payload={"status": "connecting", "ai_provider": "gemini_live", "transport": "websocket"},
    )
    db(
        "POST",
        "voice_call_events",
        payload={
            "session_id": session_id,
            "user_id": user["user_id"],
            "event": "gemini_live_token_issued",
            "details": {"model": model, "voice_name": voice_name, "expires_at": token_result.get("expireTime")},
        },
    )
    # The one-use ephemeral token is returned; GEMINI_API_KEY never leaves Render.
    return {
        "ephemeral_token": token_name,
        "expires_at": token_result.get("expireTime", expires),
        "model": model,
        "voice_name": voice_name,
        "websocket_url": "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained",
        "transport": "websocket",
        "input_audio": "audio/pcm;rate=16000",
        "output_audio": "audio/pcm;rate=24000",
    }


@app.post("/api/voice/sessions/{session_id}/end")
def end_voice_call(session_id: str, user=Depends(authenticated_user)):
    session = _voice_session_for_user(session_id, user["user_id"])
    if session["status"] not in {"accepted", "connecting", "active"}:
        raise HTTPException(409, "This call is not active")
    now = datetime.now(timezone.utc).isoformat()
    rows = db(
        "PATCH",
        "voice_call_sessions",
        params={"id": f"eq.{session_id}", "user_id": f"eq.{user['user_id']}"},
        payload={"status": "completed", "ended_at": now, "end_reason": "user_ended"},
    )
    db(
        "POST",
        "voice_call_events",
        payload={"session_id": session_id, "user_id": user["user_id"], "event": "completed"},
    )
    return {"item": rows[0] if rows else None}


def _inside_quiet_hours(now_local, start_value: str | None, end_value: str | None) -> bool:
    if not start_value or not end_value:
        return False
    current = now_local.strftime("%H:%M")
    if start_value <= end_value:
        return start_value <= current < end_value
    return current >= start_value or current < end_value


def _send_voice_call_push(token: str, session_id: str, title: str, mode: str) -> dict[str, Any]:
    is_automatic = mode in {"automatic", "both"}
    payload = {
        "to": token,
        "title": "Incoming companion call" if is_automatic else "Reminder from your companion",
        "body": title if is_automatic else f"Tap Call to talk about: {title}",
        "data": {"type": "voice_call", "session_id": session_id, "incoming_mode": mode},
        "sound": "default",
        "priority": "high",
        "channelId": "deadline-alerts",
        "categoryId": "VOICE_CALL",
    }
    try:
        response = httpx.post(EXPO_PUSH_URL, json=payload, timeout=20)
        response.raise_for_status()
        ticket = response.json().get("data", {})
        return {"status": "sent" if ticket.get("status") == "ok" else "failed", "ticket": ticket}
    except Exception as exc:
        return {"status": "failed", "error": str(exc)[:400]}


@app.post("/api/voice/test-call")
def create_test_voice_call(user=Depends(authenticated_user)):
    """Send an authenticated, opt-in test call invitation to this user's registered devices."""
    user_id = user["user_id"]
    preferences = db(
        "GET",
        "voice_call_preferences",
        params={"select": "*", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    if not preferences or not preferences[0].get("enabled"):
        raise HTTPException(409, "Enable voice calls in the app before requesting a test call")
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(
            503, "Gemini Live is not configured on the server (GEMINI_API_KEY missing)"
        )

    now = datetime.now(timezone.utc)
    recent = db(
        "GET",
        "voice_call_sessions",
        params={
            "select": "id",
            "user_id": f"eq.{user_id}",
            "created_at": f"gte.{(now - timedelta(seconds=60)).isoformat()}",
            "order": "created_at.desc",
            "limit": "1",
        },
    )
    if recent:
        raise HTTPException(429, "Please wait 60 seconds between test-call requests")

    devices = db(
        "GET",
        "companion_devices",
        params={
            "select": "id,expo_push_token,fcm_token,platform",
            "user_id": f"eq.{user_id}",
            "active": "eq.true",
            "notifications_enabled": "eq.true",
        },
    )
    # Android now uses native FCM only. Ignore stale Expo-only Android records.
    devices = [
        device for device in devices
        if (
            (str(device.get("platform") or "android").lower() == "android" and device.get("fcm_token"))
            or (
                str(device.get("platform") or "").lower() != "android"
                and (device.get("fcm_token") or device.get("expo_push_token"))
            )
        )
    ]
    if not devices:
        raise HTTPException(
            409,
            "No active native FCM Android device is registered. Open the Android app, sign in, allow notifications, and confirm COMPANION_API_URL is configured.",
        )

    mode = preferences[0].get("incoming_mode", "both")
    initiation_mode = "automatic" if mode in {"automatic", "both"} else "notification"
    created = db(
        "POST",
        "voice_call_sessions",
        payload={
            "user_id": user_id,
            "reminder_id": None,
            "status": "ringing",
            "initiation_mode": initiation_mode,
            "transport": "websocket",
            "ai_provider": "gemini_live",
            "title": "Personal AI Companion test call",
            "context": {"source": "manual_test", "test_call": True},
        },
    )
    if not created:
        raise HTTPException(502, "Could not create the test-call session")
    session = created[0]
    session_id = session["id"]
    db(
        "POST",
        "voice_call_events",
        payload={
            "session_id": session_id,
            "user_id": user_id,
            "event": "test_call_created",
            "details": {"device_count": len(devices), "mode": mode},
        },
    )

    results = []
    for device in devices:
        outcome = None
        is_android = str(device.get("platform") or "android").lower() == "android"
        if is_android:
            # Never report success from an obsolete Expo token for a native Android build.
            outcome = _send_fcm_voice_call_push(
                device["fcm_token"], session_id, "Personal AI Companion test call", mode
            )
        else:
            if device.get("fcm_token"):
                outcome = _send_fcm_voice_call_push(
                    device["fcm_token"], session_id, "Personal AI Companion test call", mode
                )
            if (
                (not outcome or outcome.get("status") != "sent")
                and device.get("expo_push_token")
            ):
                outcome = _send_voice_call_push(
                    device["expo_push_token"], session_id, "Personal AI Companion test call", mode
                )
        if outcome is None:
            continue
        results.append({"device_id": device["id"], **outcome})
        db(
            "POST",
            "voice_call_events",
            payload={
                "session_id": session_id,
                "user_id": user_id,
                "event": "test_push_" + outcome["status"],
                "details": {"device_id": device["id"], **outcome},
            },
        )

    accepted_by_provider = sum(item["status"] == "sent" for item in results)
    if accepted_by_provider == 0:
        db(
            "PATCH",
            "voice_call_sessions",
            params={"id": f"eq.{session_id}"},
            payload={
                "status": "failed",
                "ended_at": datetime.now(timezone.utc).isoformat(),
                "end_reason": "push_delivery_failed",
            },
        )
        db(
            "POST",
            "voice_call_events",
            payload={"session_id": session_id, "user_id": user_id, "event": "test_call_failed"},
        )
        provider_errors = [
            f"{item.get('provider', 'push')}: {item.get('error', 'unknown provider error')}"
            for item in results
        ]
        error_summary = "; ".join(provider_errors) or "No usable native FCM device token was found."
        raise HTTPException(
            502,
            f"Native Android push failed. {error_summary}",
        )

    return {
        "session_id": session_id,
        "status": "ringing",
        "devices_targeted": len(devices),
        "notifications_accepted_by_provider": accepted_by_provider,
        "results": results,
        "note": "Expo acceptance is not proof of device delivery. Accept the incoming notification in the app, then connect audio.",
    }


@app.post("/api/internal/voice/dispatch/due")
def scheduled_voice_dispatch_due(x_dispatch_secret: str | None = Header(default=None)):
    """Create opt-in in-app call invitations for reminders that became due."""
    import hmac
    from zoneinfo import ZoneInfo

    expected = os.getenv("COMPANION_DISPATCH_SECRET", "")
    if (
        not expected
        or not x_dispatch_secret
        or not hmac.compare_digest(x_dispatch_secret, expected)
    ):
        raise HTTPException(401, "Invalid dispatch secret")

    now = datetime.now(timezone.utc)
    due = db(
        "GET",
        "reminders",
        params={
            "select": "id,user_id,title,notes,due_at,status",
            "status": "eq.pending",
            "due_at": f"lte.{now.isoformat()}",
            "order": "due_at.asc",
            "limit": "100",
        },
    )
    results = []
    for reminder in due:
        user_id = reminder["user_id"]
        preferences = db(
            "GET",
            "voice_call_preferences",
            params={"select": "*", "user_id": f"eq.{user_id}", "limit": "1"},
        )
        if not preferences or not preferences[0].get("enabled"):
            continue
        pref = preferences[0]
        try:
            local_now = now.astimezone(ZoneInfo(pref.get("timezone") or "Asia/Kolkata"))
        except Exception:
            local_now = now
        if _inside_quiet_hours(
            local_now, pref.get("quiet_hours_start"), pref.get("quiet_hours_end")
        ):
            continue

        # Enforce a per-local-day call cap and one invitation per reminder.
        local_midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        day_start_utc = local_midnight.astimezone(timezone.utc).isoformat()
        prior_today = db(
            "GET",
            "voice_call_sessions",
            params={
                "select": "id",
                "user_id": f"eq.{user_id}",
                "created_at": f"gte.{day_start_utc}",
                "limit": "31",
            },
        )
        if len(prior_today) >= int(pref.get("max_calls_per_day", 5)):
            continue
        existing = db(
            "GET",
            "voice_call_sessions",
            params={"select": "id", "reminder_id": f"eq.{reminder['id']}", "limit": "1"},
        )
        if existing:
            continue

        mode = pref.get("incoming_mode", "both")
        initiation_mode = "automatic" if mode in {"automatic", "both"} else "notification"
        created = db(
            "POST",
            "voice_call_sessions",
            payload={
                "user_id": user_id,
                "reminder_id": reminder["id"],
                "status": "ringing",
                "initiation_mode": initiation_mode,
                "transport": "websocket",
                "ai_provider": "gemini_live",
                "title": reminder["title"],
                "context": {"notes": reminder.get("notes", "")},
            },
        )
        if not created:
            continue
        call_session = created[0]
        db(
            "POST",
            "voice_call_events",
            payload={
                "session_id": call_session["id"],
                "user_id": user_id,
                "event": "ringing",
                "details": {"mode": mode},
            },
        )
        devices = db(
            "GET",
            "companion_devices",
            params={
                "select": "id,expo_push_token,fcm_token,platform",
                "user_id": f"eq.{user_id}",
                "active": "eq.true",
                "notifications_enabled": "eq.true",
            },
        )
        sent = 0
        for device in devices:
            outcomes = []
            is_android = str(device.get("platform") or "android").lower() == "android"
            if is_android:
                if device.get("fcm_token"):
                    outcomes.append(
                        _send_fcm_voice_call_push(
                            device["fcm_token"], call_session["id"], reminder["title"], mode
                        )
                    )
                else:
                    outcomes.append({
                        "status": "failed",
                        "provider": "fcm",
                        "error": "Native Android device has no FCM token; legacy Expo fallback is disabled.",
                    })
            else:
                if device.get("fcm_token"):
                    outcomes.append(
                        _send_fcm_voice_call_push(
                            device["fcm_token"], call_session["id"], reminder["title"], mode
                        )
                    )
                # Keep the legacy Expo fallback only for non-Android devices.
                if (
                    device.get("expo_push_token")
                    and not any(item.get("status") == "sent" for item in outcomes)
                ):
                    outcomes.append(
                        _send_voice_call_push(
                            device["expo_push_token"], call_session["id"], reminder["title"], mode
                        )
                    )
            for outcome in outcomes:
                provider = outcome.get("provider", "expo")
                db(
                    "POST",
                    "push_deliveries",
                    payload={
                        "user_id": user_id,
                        "device_id": device["id"],
                        "reminder_id": reminder["id"],
                        "provider": provider,
                        "status": outcome["status"],
                        "provider_response": outcome,
                    },
                )
                sent += outcome["status"] == "sent"
        results.append(
            {
                "reminder_id": reminder["id"],
                "session_id": call_session["id"],
                "devices_notified": sent,
                "mode": mode,
            }
        )
    return {
        "processed": len(results),
        "results": results,
        "note": "Push wakes the app when Android permits. Full-screen native ringing requires the Android development build.",
    }
