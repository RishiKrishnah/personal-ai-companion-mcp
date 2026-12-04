# Personal AI Companion

A personal assistant with a shared Supabase data layer, a ChatGPT MCP adapter, and an Android app.

## Current architecture

- **Android:** Expo / React Native app in `mobile/`, package ID `com.personalai.companion`.
- **Identity and database:** Supabase Auth + Postgres with Row Level Security.
- **ChatGPT integration:** existing Python MCP server in `companion/`, hosted on Render.
- **Consent page:** existing Cloudflare Pages app in `consent/`.

The Render Docker build still copies only the existing Python MCP files. The Cloudflare Pages project should continue using `consent/` as its build output directory. Mobile and SQL additions do not change either deployment's entry point.

## Phase 1: Supabase database

Apply `supabase/migrations/202612040001_initial_companion_schema.sql` in the Supabase SQL Editor. It creates profiles, reminders, call requests and assistant instructions, with user-scoped RLS.

Set these environment variables in **Render** (never in GitHub or the mobile app):

- `COMPANION_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co`
- `COMPANION_SUPABASE_SERVICE_ROLE_KEY=...` (Supabase service-role/secret key)

The Python MCP server uses the service-role key only on the server and explicitly filters every query by the authenticated JWT subject. The Android app uses only the Supabase publishable key and is protected by RLS.

**Important:** Existing JSON records are not automatically copied into Postgres. Export/back up the current Render data before switching the Render environment variables. Import legacy records only after confirming each record's `user_id` is the intended Supabase Auth user UUID. Do not assign unowned records to a user by guesswork.

Without the two Render variables, the MCP server continues in local JSON development mode. Render's filesystem is not durable unless a persistent disk is configured.

## Phase 2: Android app

See [mobile/README.md](mobile/README.md). Configure `mobile/.env` with:

```env
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Run `npm install` and `npx expo start` from `mobile/`. The app supports email/password sign-in, registration, shared reminder listing, reminder creation, completion, and system/light/dark appearance.

Build an APK with EAS:

```bash
npm install -g eas-cli
eas login
cd mobile
eas build --platform android --profile preview
```

The first EAS build may ask to create an Expo project and Android signing credentials. Keep those credentials in Expo EAS; do not commit keystores.

## Current scope and boundaries

Phase 1–2 does not yet deliver push notifications, background reminder dispatch, recurring reminders, call placement, or external actions. Those belong to later phases. A saved reminder is stored in Postgres; an actual notification is not sent by this release.

## Existing deployments

- Render: `https://personal-ai-companion-mcp.onrender.com/mcp`
- Cloudflare consent: `https://personal-ai-companion-consent.pages.dev/`

Keep Render's existing Dockerfile, start command and environment variables. Keep Cloudflare Pages root/build output pointed at `consent`. After a GitHub push, check each provider's deployment status rather than assuming the deployment succeeded.


## Phase 3: Admin dashboard and operations API

The admin console runs as a separate Render web service using this repository/container image and the same Supabase project. Configure its start command as:

```bash
uvicorn admin_server:app --host 0.0.0.0 --port $PORT
```

Set `COMPANION_SUPABASE_URL`, `COMPANION_SUPABASE_SERVICE_ROLE_KEY`, `COMPANION_SUPABASE_ISSUER`, `COMPANION_SUPABASE_PUBLISHABLE_KEY`, and `COMPANION_ADMIN_USER_IDS` on that service. The admin allowlist is a comma-separated list of Supabase Auth user UUIDs. Only allowlisted users can access administrative endpoints. The service-role key remains server-side and is never returned to the browser.

Apply `supabase/migrations/202612040002_admin_management.sql` in the Supabase SQL Editor. The migration adds notification preferences, device registrations, push delivery receipts, and activity logs. The dashboard provides centralized reminder management, notification settings, Expo push dispatch, mock call request management, device inventory, and audit logs.

The dashboard can manually dispatch an individual reminder or all currently due reminders. For automatic dispatch, configure a Render Cron Job to call `POST /api/internal/dispatch/due` with the `X-Dispatch-Secret` header set to `COMPANION_DISPATCH_SECRET`. Keep this secret only in Render environment settings; do not expose it to the browser or mobile app. Expo push tickets marked successful mean Expo accepted the message, not that Android displayed it.

**Current boundaries:** call requests remain mock-only; no phone call is placed. Push dispatch requires active device records with valid Expo push tokens. Register tokens using `POST /api/device/register` with the signed-in user's Supabase access token. The existing local notification scheduler is separate from remote push delivery. Test on a native Android build, not Expo Go.


## Phase 4: Internet-based voice calls (in-app VoIP)

This feature uses the **Gemini Live API** over a stateful WebSocket for low-latency, bidirectional audio. It does **not** use a phone number, SIM dialling, PSTN, Exotel, or a carrier. The user must explicitly enable voice calls; the database default is disabled. Gemini Live streams PCM audio (16 kHz input and 24 kHz output) and supports natural interruption/barge-in.

### Backend setup

1. Apply `supabase/migrations/202612040003_in_app_voice_calls.sql` in the Supabase SQL Editor.
2. Add this server-only environment variable to the **admin Render service**:
   - `GEMINI_API_KEY` — Google AI Studio Gemini API key. Never add it to Expo/EAS variables or the mobile app.
3. Optional model and voice overrides:
   - `GEMINI_LIVE_MODEL=gemini-3.8-live`
   - `GEMINI_LIVE_VOICE=Aoede`
4. Add a Render Cron Job that calls this endpoint once per minute:
   - Method: `POST`
   - URL: `https://admin-portal-personal-ai-companion-mcp.onrender.com/api/internal/voice/dispatch/due`
   - Header: `X-Dispatch-Secret: <same COMPANION_DISPATCH_SECRET configured on the admin service>`

The endpoint only creates invitations for pending reminders when voice calling is enabled, respects configured quiet hours and per-day call limits, and avoids duplicate sessions for a reminder. It sends a high-priority Expo push invitation to registered devices. A successful Expo ticket means the provider accepted the push, not that Android displayed it.

### Authenticated mobile API

- `GET /api/voice/preferences` and `PUT /api/voice/preferences`: read/update opt-in, incoming mode (`automatic`, `notification`, or `both`), quiet hours, timezone and daily call limit.
- `GET /api/voice/sessions`: list the signed-in user's recent call sessions.
- `POST /api/voice/sessions/{id}/respond`: accept or decline a ringing session.
- `POST /api/voice/sessions/{id}/live-credential`: mint a one-use, short-lived Gemini Live ephemeral token after acceptance.
- `POST /api/voice/sessions/{id}/end`: end an active session.

The API verifies Supabase identity and session ownership. It never returns the long-lived Gemini API key. The ephemeral token is limited to one use and expires after five minutes. The client connects to Gemini Live over the constrained WebSocket endpoint; the client sends 16 kHz PCM input and plays 24 kHz PCM output. The session setup includes the reminder context and companion instructions.

### Remaining mobile/native work

The current mobile app does not yet implement the incoming-call screen, notification Call/Decline actions, Gemini Live WebSocket audio streaming, PCM microphone capture/playback, or native Android Telecom/CallKeep integration. Those require a custom EAS development build; Expo Go is not sufficient for validating native incoming-call UI or low-latency audio. Automatic ringing while the app is backgrounded depends on Android delivering the push and allowing the native call service to start; it cannot be guaranteed when notifications are disabled, the device is offline, or the OS blocks background execution.

The selected mode is `both`: the intended experience is native incoming-call ringing plus a notification with a Call action. The app must still provide a visible decline option, quiet hours, microphone permission and a clear way to disable voice calls. Do not enable production calling until the mobile/native stage is implemented and tested.
