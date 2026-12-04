"""Supabase JWT verification for the MCP resource server."""
from __future__ import annotations

import os
from typing import Any

import jwt
from jwt import PyJWKClient
from mcp.server.auth.provider import AccessToken, TokenVerifier

SUPABASE_ISSUER = os.getenv(
    "MCP_AUTH_ISSUER_URL",
    "https://auth.example.com",
).rstrip("/")
MCP_RESOURCE_URL = os.getenv(
    "MCP_RESOURCE_URL",
    "http://127.0.0.1:8000/mcp",
)
CHATGPT_OAUTH_CLIENT_ID = os.getenv("CHATGPT_OAUTH_CLIENT_ID", "")
JWKS_URL = f"{SUPABASE_ISSUER}/.well-known/jwks.json"

# PyJWKClient caches signing keys and refreshes them when Supabase rotates keys.
_jwks_client = PyJWKClient(JWKS_URL, cache_keys=True, lifespan=300)


class SupabaseJWTVerifier(TokenVerifier):
    """Verify Supabase-issued JWTs for this MCP resource and ChatGPT OAuth client."""

    async def verify_token(self, token: str) -> AccessToken | None:
        if not CHATGPT_OAUTH_CLIENT_ID:
            return None

        try:
            signing_key = _jwks_client.get_signing_key_from_jwt(token)
            claims: dict[str, Any] = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                audience=MCP_RESOURCE_URL,
                issuer=SUPABASE_ISSUER,
                leeway=30,
                options={"require": ["exp", "iat", "sub", "iss", "aud"]},
            )
        except Exception:
            # Invalid, expired, incorrectly signed, or wrong-audience tokens fail closed.
            return None

        client_id = claims.get("client_id")
        subject = claims.get("sub")
        if client_id != CHATGPT_OAUTH_CLIENT_ID or not isinstance(subject, str) or not subject:
            return None

        if claims.get("is_anonymous") is True:
            return None

        audience = claims.get("aud")
        if isinstance(audience, list):
            if MCP_RESOURCE_URL not in audience:
                return None
        elif audience != MCP_RESOURCE_URL:
            return None

        return AccessToken(
            token=token,
            client_id=client_id,
            scopes=[],
            resource=MCP_RESOURCE_URL,
            subject=subject,
            expires_at=int(claims["exp"]),
            claims=claims,
        )
