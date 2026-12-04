xft5xtyKPNfsqSPRczVUUe_wvBX05flUzuPR1EbWFgo

# Personal AI Companion — MCP Prototype (Python)

A runnable MCP server that exposes six mock tools for a future personal AI calling assistant.

**Safety boundary:** this is a standalone prototype. It does not place phone calls, send messages,
read Gmail, access ChatGPT account data, or execute external actions. It writes mock records to a
local JSON file.

## Features

MCP tools:
- `get_assistant_status`
- `create_reminder`
- `list_reminders`
- `request_phone_call` — records a mock call request only
- `get_recent_calls`
- `send_assistant_instruction` — stores a mock instruction only

Also exposes:
- Resource: `companion://about`
- Prompt: `plan_daily_briefing`

The business logic is separated from the MCP transport in `companion/service.py`. This makes it
easier to replace JSON storage with Supabase/PostgreSQL and later build another transport adapter.

## Requirements

- Python 3.11 or newer
- Node.js 18+ (only needed for the MCP Inspector / `npx`)
- Internet access for installing packages

The project uses the official MCP Python SDK v2 (`mcp[cli]`). HTTP transport is protected by a development-only static bearer token verifier. See the official SDK docs:
https://py.sdk.modelcontextprotocol.io/

## Windows PowerShell setup

```powershell
cd personal-ai-companion-mcp

py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
pip install -e .
```

If PowerShell blocks activation, use:

```powershell
.\.venv\Scripts\python.exe -m pip install -e .
```

## Linux / macOS setup

```bash
cd personal-ai-companion-mcp
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -e .
```

## Test with MCP Inspector (recommended)

The easiest path is the SDK's development command. It launches the server as a local stdio
subprocess and opens the Inspector UI.

```bash
uvx --python 3.11 --with "mcp[cli]>=2.0,<3.0" mcp dev server.py
```

Or, after installing the project into your active virtual environment:

```bash
mcp dev server.py
```

In Inspector:
1. Select the local server connection created by `mcp dev`.
2. Open **Tools**.
3. Run `get_assistant_status` with no arguments.
4. Run `create_reminder` with:
   - `title`: `Submit project report`
   - `due_at`: an ISO timestamp with timezone, e.g. `2026-12-05T09:00:00+05:30`
   - `notes`: `Review the final PDF`
5. Run `list_reminders` with `status` = `pending`.
6. Run `request_phone_call` with:
   - `scheduled_for`: `2026-12-05T09:00:00+05:30`
   - `reason`: `Remind me about the project report`
   - `urgency`: `normal`
7. Run `get_recent_calls` and confirm the request is marked `queued_mock`.
8. Run `send_assistant_instruction` with `instruction` = `Prepare my morning briefing`.
9. Open **Resources** and read `companion://about`.
10. Open **Prompts** and run `plan_daily_briefing`.

The Inspector is a Node.js application. `mcp dev` uses `npx`, so Node.js/npm must be installed
and available on PATH.

## Configure bearer-token authentication

The Streamable HTTP transport requires an `Authorization: Bearer <token>` header.

Generate a strong local token in PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$env:MCP_ACCESS_TOKEN = $token
$env:MCP_RESOURCE_URL = "http://127.0.0.1:8000/mcp"
$env:MCP_AUTH_ISSUER_URL = "https://auth.example.com"
Write-Host "Local MCP token: $token"
```

Keep the token private. Set it in the same PowerShell window that starts the server.
Do not paste it into source files or commit it to Git.

For local HTTP testing:

```powershell
python server.py --transport streamable-http
```

The static token verifier is a development gate, not a complete OAuth implementation.
The `auth.example.com` issuer value is a placeholder for local testing and does not issue
tokens. Before connecting ChatGPT or exposing the service publicly, replace this with a
real OAuth 2.1 authorization server and a verifier that validates its access tokens.

The MCP endpoint is:

```text
http://127.0.0.1:8000/mcp
```

Then start Inspector separately in a second terminal:

```powershell
npx -y @modelcontextprotocol/inspector
```

Choose **Streamable HTTP** in the Inspector and enter `http://127.0.0.1:8000/mcp`.
Open the **Authentication** section, select Bearer Token (or the equivalent bearer-token
option in your Inspector version), and paste the value of `$env:MCP_ACCESS_TOKEN`.
Connect and test `get_assistant_status`.

If Inspector presents an OAuth discovery flow instead of a manual bearer-token field, use
the SDK's local MCP client test below; this prototype does not host an OAuth login/consent
server.

To bind to a different interface/port:

```powershell
$env:MCP_HOST="127.0.0.1"
$env:MCP_PORT="8000"
python server.py --transport streamable-http
```

Do not expose this prototype publicly as-is. It has no user authentication, tenant isolation, or
production-grade database. Keep it on localhost while testing.

## Run unit tests

```powershell
pip install -e ".[dev]"
pytest -q
```

The auth tests verify that the configured bearer token is accepted and incorrect or missing
tokens are rejected by the verifier.

## Data storage

By default, data is written to `./data/mock_db.json`. To change the path:

PowerShell:
```powershell
$env:COMPANION_DATA_FILE="C:\temp\companion-demo.json"
```

Linux/macOS:
```bash
export COMPANION_DATA_FILE="$HOME/.personal-ai-companion/mock_db.json"
```

The JSON file persists reminders, mock call requests, and instructions between restarts.

## Example prompts to test

- "Check whether my Personal AI Companion is online."
- "Remind me tomorrow at 9 AM to submit my project report."
- "Show my pending reminders."
- "Request a call tomorrow at 9 AM to remind me to prepare for my review."
- "Show my recent call requests."
- "Tell my assistant to prepare a morning briefing."

For date/time tools, provide a complete ISO-8601 datetime including the correct local offset. The
server validates the timezone rather than guessing it.

## Future deployment and Cloudflare note

The current server uses the official MCP Python SDK and Streamable HTTP transport. It can be run
in a normal Python environment or container. The static bearer token is suitable only for local
development and controlled demos, not a public ChatGPT deployment.

Cloudflare Workers now has a Python Workers runtime, but Python package compatibility is based on
the Workers/Pyodide package environment. Do not assume every dependency of the MCP Python SDK is
compatible there without testing. The project deliberately separates:
- business logic (`companion/service.py`)
- storage (`companion/store.py`)
- MCP transport (`companion/server.py`)

A practical future architecture is to keep the domain logic and API contracts, then either:
1. run this MCP server in a Python container and put Cloudflare in front of it; or
2. implement a thin TypeScript MCP/HTTP adapter on Cloudflare Workers that calls the same backend
   APIs.

This is more portable than coupling the business logic to a specific hosting runtime.

## Security status and production requirements

Implemented in this prototype:
- Streamable HTTP bearer-token verification using the official MCP SDK `TokenVerifier`.
- Constant-time token comparison.
- Required `companion:read` scope.
- Resource URL validation.
- No token hardcoded in source code.

Still required before production:
- Replace the static token with a real OAuth 2.1 authorization server and JWT/introspection verifier.
- Add per-user identity and tenant isolation.
- Add tenant isolation and authorization checks to every tool.
- Store secrets in a secret manager, never in source code.
- Add rate limits and audit logs.
- Require confirmation for consequential actions.
- Validate and normalize every input.
- Replace the JSON store with a durable database.
- Add idempotency keys for call scheduling and reminder creation.
- Do not let an LLM run arbitrary shell commands or SQL.

## Project structure

```text
personal-ai-companion-mcp/
├── companion/
│   ├── __init__.py
│   ├── server.py
│   ├── service.py
│   └── store.py
├── data/
│   └── .gitkeep
├── tests/
│   └── test_service.py
├── .env.example
├── .gitignore
├── Dockerfile
├── pyproject.toml
├── requirements.txt
├── server.py
└── README.md
```
