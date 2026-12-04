import asyncio
from types import SimpleNamespace

import jwt

from companion import auth


class FakeJWKS:
    def get_signing_key_from_jwt(self, token):
        return SimpleNamespace(key="test-public-key")


def test_accepts_valid_chatgpt_supabase_token(monkeypatch):
    monkeypatch.setattr(auth, "CHATGPT_OAUTH_CLIENT_ID", "chatgpt-client")
    monkeypatch.setattr(auth, "MCP_RESOURCE_URL", "https://mcp.example.com/mcp")
    monkeypatch.setattr(auth, "SUPABASE_ISSUER", "https://project.supabase.co/auth/v1")
    monkeypatch.setattr(auth, "_jwks_client", FakeJWKS())

    expected = {
        "iss": "https://project.supabase.co/auth/v1",
        "aud": "https://mcp.example.com/mcp",
        "exp": 2000000000,
        "iat": 1999999000,
        "sub": "user-123",
        "client_id": "chatgpt-client",
        "is_anonymous": False,
    }
    monkeypatch.setattr(jwt, "decode", lambda *args, **kwargs: expected)

    result = asyncio.run(auth.SupabaseJWTVerifier().verify_token("signed-token"))
    assert result is not None
    assert result.subject == "user-123"
    assert result.client_id == "chatgpt-client"
    assert result.resource == "https://mcp.example.com/mcp"
    assert result.claims["sub"] == "user-123"


def test_rejects_wrong_oauth_client(monkeypatch):
    monkeypatch.setattr(auth, "CHATGPT_OAUTH_CLIENT_ID", "expected-client")
    monkeypatch.setattr(auth, "_jwks_client", FakeJWKS())
    claims = {
        "iss": auth.SUPABASE_ISSUER,
        "aud": auth.MCP_RESOURCE_URL,
        "exp": 2000000000,
        "iat": 1999999000,
        "sub": "user-123",
        "client_id": "another-client",
    }
    monkeypatch.setattr(jwt, "decode", lambda *args, **kwargs: claims)
    assert asyncio.run(auth.SupabaseJWTVerifier().verify_token("token")) is None


def test_rejects_anonymous_user(monkeypatch):
    monkeypatch.setattr(auth, "CHATGPT_OAUTH_CLIENT_ID", "expected-client")
    monkeypatch.setattr(auth, "_jwks_client", FakeJWKS())
    claims = {
        "iss": auth.SUPABASE_ISSUER,
        "aud": auth.MCP_RESOURCE_URL,
        "exp": 2000000000,
        "iat": 1999999000,
        "sub": "user-123",
        "client_id": "expected-client",
        "is_anonymous": True,
    }
    monkeypatch.setattr(jwt, "decode", lambda *args, **kwargs: claims)
    assert asyncio.run(auth.SupabaseJWTVerifier().verify_token("token")) is None


def test_rejects_when_client_id_not_configured(monkeypatch):
    monkeypatch.setattr(auth, "CHATGPT_OAUTH_CLIENT_ID", "")
    assert asyncio.run(auth.SupabaseJWTVerifier().verify_token("token")) is None
