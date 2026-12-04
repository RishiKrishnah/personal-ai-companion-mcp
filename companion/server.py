"""MCP tool definitions and bearer-token protection for Personal AI Companion."""

from __future__ import annotations

import hmac
import os

from pydantic import AnyHttpUrl
from mcp.server import MCPServer
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings

from . import service


MCP_RESOURCE_URL = os.getenv(
    "MCP_RESOURCE_URL",
    "http://127.0.0.1:8000/mcp",
)
MCP_AUTH_ISSUER_URL = os.getenv(
    "MCP_AUTH_ISSUER_URL",
    "https://auth.example.com",
)
MCP_ACCESS_TOKEN = os.getenv("MCP_ACCESS_TOKEN", "")


class StaticBearerTokenVerifier(TokenVerifier):
    """Development-only verifier for one manually provisioned bearer token."""

    async def verify_token(self, token: str) -> AccessToken | None:
        if not MCP_ACCESS_TOKEN or not hmac.compare_digest(token, MCP_ACCESS_TOKEN):
            return None

        return AccessToken(
            token=token,
            client_id="personal-ai-companion-local-client",
            scopes=["companion:read", "companion:write"],
            resource=MCP_RESOURCE_URL,
        )


mcp = MCPServer(
    "Personal AI Companion",
    token_verifier=StaticBearerTokenVerifier(),
    auth=AuthSettings(
        issuer_url=AnyHttpUrl(MCP_AUTH_ISSUER_URL),
        resource_server_url=AnyHttpUrl(MCP_RESOURCE_URL),
        required_scopes=["companion:read"],
        validate_token_resource=True,
    ),
)


@mcp.tool()
def get_assistant_status() -> dict:
    """Check whether the Personal AI Companion backend is online."""
    return service.assistant_status()


@mcp.tool()
def create_reminder(
    title: str,
    due_at: str,
    notes: str = "",
) -> dict:
    """Create a mock reminder."""
    return service.create_reminder(
        title=title,
        due_at=due_at,
        notes=notes,
    )


@mcp.tool()
def list_reminders(status: str = "all") -> dict:
    """List reminders."""
    return service.list_reminders(status=status)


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
    )


@mcp.tool()
def get_recent_calls(limit: int = 10) -> dict:
    """Get recent mock call requests."""
    return service.get_recent_calls(limit=limit)


@mcp.tool()
def send_assistant_instruction(
    instruction: str,
    priority: str = "normal",
) -> dict:
    """Store an instruction for the mock assistant."""
    return service.send_assistant_instruction(
        instruction=instruction,
        priority=priority,
    )


@mcp.resource("companion://about")
def companion_about() -> str:
    """Describe this MCP server and its safety boundaries."""
    return (
        "Personal AI Companion MCP prototype. All data is mock/local JSON data. "
        "It can create mock reminders, queue mock call requests, and store mock "
        "instructions. It cannot place calls, send messages, access email, "
        "or execute external actions."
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
