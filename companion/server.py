"""MCP tools and Supabase OAuth resource-server authentication."""
from __future__ import annotations

import os

from pydantic import AnyHttpUrl
from mcp.server import MCPServer
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.settings import AuthSettings

from . import service
from .auth import SupabaseJWTVerifier

MCP_RESOURCE_URL = os.getenv(
    "MCP_RESOURCE_URL",
    "http://127.0.0.1:8000/mcp",
)
MCP_AUTH_ISSUER_URL = os.getenv(
    "MCP_AUTH_ISSUER_URL",
    "https://auth.example.com",
)

mcp = MCPServer(
    "Personal AI Companion",
    token_verifier=SupabaseJWTVerifier(),
    auth=AuthSettings(
        issuer_url=AnyHttpUrl(MCP_AUTH_ISSUER_URL),
        resource_server_url=AnyHttpUrl(MCP_RESOURCE_URL),
        # Supabase OAuth scopes describe OIDC profile access, not MCP tool permissions.
        required_scopes=[],
        validate_token_resource=True,
    ),
)


def _user_id() -> str:
    """Return the authenticated Supabase subject; stdio is local trusted development."""
    access_token = get_access_token()
    if access_token is None:
        return "local-development"
    if not access_token.subject:
        raise RuntimeError("Authenticated token has no subject")
    return access_token.subject


@mcp.tool()
def get_assistant_status() -> dict:
    """Check whether the Personal AI Companion backend is online."""
    return service.assistant_status()


@mcp.tool()
def create_reminder(title: str, due_at: str, notes: str = "") -> dict:
    """Create a reminder for the authenticated user in shared storage."""
    return service.create_reminder(title=title, due_at=due_at, notes=notes, user_id=_user_id())


@mcp.tool()
def list_reminders(status: str = "all") -> dict:
    """List reminders belonging only to the authenticated user."""
    return service.list_reminders(status=status, user_id=_user_id())


@mcp.tool()
def request_phone_call(
    scheduled_for: str,
    reason: str,
    urgency: str = "normal",
) -> dict:
    """Queue a mock phone-call request. Does not place a real call."""
    return service.request_phone_call(
        scheduled_for=scheduled_for,
        reason=reason,
        urgency=urgency,
        user_id=_user_id(),
    )


@mcp.tool()
def get_recent_calls(limit: int = 10) -> dict:
    """Get recent mock call requests belonging only to the authenticated user."""
    return service.get_recent_calls(limit=limit, user_id=_user_id())


@mcp.tool()
def send_assistant_instruction(instruction: str, priority: str = "normal") -> dict:
    """Store a mock instruction for the authenticated user."""
    return service.send_assistant_instruction(
        instruction=instruction,
        priority=priority,
        user_id=_user_id(),
    )


@mcp.resource("companion://about")
def companion_about() -> str:
    """Describe this MCP server and its safety boundaries."""
    return (
        "Personal AI Companion MCP server. Reminder and mock-action data use Supabase Postgres when "
        "server-side Supabase credentials are configured; local development can use JSON storage. "
        "It can create reminders, queue mock call requests, and store mock instructions. "
        "It cannot place calls, send messages, access email, or execute external actions."
    )


@mcp.prompt()
def plan_daily_briefing(date: str = "today") -> str:
    """Create a prompt for preparing a daily briefing."""
    return (
        f"Prepare a concise personal briefing for {date}. "
        "First inspect pending reminders and recent call requests using "
        "the available tools. Separate urgent items from routine items "
        "and do not claim any real-world action occurred."
    )
