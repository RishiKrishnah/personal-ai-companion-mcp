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
