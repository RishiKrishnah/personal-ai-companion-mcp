import asyncio

from companion.server import StaticBearerTokenVerifier


def test_accepts_configured_token(monkeypatch):
    monkeypatch.setattr("companion.server.MCP_ACCESS_TOKEN", "test-secret-token")
    verifier = StaticBearerTokenVerifier()
    result = asyncio.run(verifier.verify_token("test-secret-token"))
    assert result is not None
    assert result.client_id == "personal-ai-companion-local-client"
    assert "companion:read" in result.scopes


def test_rejects_wrong_token(monkeypatch):
    monkeypatch.setattr("companion.server.MCP_ACCESS_TOKEN", "test-secret-token")
    verifier = StaticBearerTokenVerifier()
    assert asyncio.run(verifier.verify_token("wrong-token")) is None


def test_rejects_when_no_token_configured(monkeypatch):
    monkeypatch.setattr("companion.server.MCP_ACCESS_TOKEN", "")
    verifier = StaticBearerTokenVerifier()
    assert asyncio.run(verifier.verify_token("anything")) is None
