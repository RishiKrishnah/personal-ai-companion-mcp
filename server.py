"""Entrypoint for MCP Inspector and Streamable HTTP testing."""

from __future__ import annotations

import argparse
import os

from mcp.server.transport_security import TransportSecuritySettings
from companion.server import mcp


def main() -> None:
    parser = argparse.ArgumentParser(description="Personal AI Companion MCP server")
    parser.add_argument(
        "--transport",
        choices=("stdio", "streamable-http"),
        default="stdio",
    )
    args = parser.parse_args()

    if args.transport == "stdio":
        mcp.run()
        return

    host = os.getenv("MCP_HOST", "127.0.0.1")
    port = int(os.getenv("MCP_PORT", "8000"))

    public_host = os.getenv("MCP_PUBLIC_HOST", "").strip()

    allowed_hosts = [
        "127.0.0.1:*",
        "localhost:*",
    ]

    allowed_origins = [
        "http://127.0.0.1:*",
        "http://localhost:*",
    ]

    if public_host:
        allowed_hosts.append(public_host)
        allowed_origins.append(f"https://{public_host}")

    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=allowed_hosts,
        allowed_origins=allowed_origins,
    )

    mcp.run(
        transport="streamable-http",
        host=host,
        port=port,
        transport_security=security,
    )


if __name__ == "__main__":
    main()
