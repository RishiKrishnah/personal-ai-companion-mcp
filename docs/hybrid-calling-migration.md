# Hybrid Android calling migration

## Scope

This migration introduces a native Android incoming-call surface while retaining the existing Personal AI Companion call backend and Gemini Live audio engine. The first rollout is additive: existing Expo push registrations and reminder notifications continue to work.

## Current repository contracts

- Authentication: Supabase access token, obtained from the existing Supabase client.
- Device registration: `POST /api/device/register`.
- Call preferences: `GET/PUT /api/voice/preferences`.
- Incoming call sessions: `GET /api/voice/sessions`.
- Answer/decline: `POST /api/voice/sessions/{session_id}/respond`.
- Gemini Live credential: `POST /api/voice/sessions/{session_id}/live-credential`.
- End call: `POST /api/voice/sessions/{session_id}/end`.
- Gemini audio implementation: `mobile/lib/gemini-live-audio.ts` (16 kHz PCM input, 24 kHz PCM output, WebSocket transport).

## Phase 1 — additive FCM registration foundation

- `companion_devices.fcm_token` is nullable and has a unique `(user_id, fcm_token)` index; PostgreSQL permits multiple NULL token values.
- `POST /api/device/register` accepts either the existing `expo_push_token` or a new `fcm_token`.
- Existing Expo clients continue using the same request body and conflict target.
- FCM token registration is only storage groundwork in this phase. The backend still dispatches Expo pushes; FCM delivery is not enabled yet.
- Apply `supabase/migrations/202612060001_add_fcm_device_tokens.sql` before deploying the updated API.

## Phase 2 — native incoming-call UI (in progress)

- [x] An Expo incoming-call notification Answer response is deduplicated within the running app process, sent to the existing answer endpoint, and routed to the active-call screen.
- [x] The accepted-notification route now requests automatic Gemini Live connection; the user no longer needs a second `Connect audio` tap after answering an in-app notification.
- [ ] Add a React Native call UI bridge compatible with React Native 0.88.1 / Android and lock dependencies in `package-lock.json`.
- [ ] Add a native FirebaseMessagingService, FCM token retrieval/rotation, and native notification action receiver.
- [ ] Integrate Android Telecom/ConnectionService (or a maintained CallKeep-compatible bridge) for native lock-screen ringing and Answer/Decline.
- [ ] Register native FCM tokens from Android and send them alongside legacy Expo tokens.
- [ ] Add Firebase Admin FCM delivery behind a provider switch, retaining Expo fallback until device tests pass.
- [x] Backend Answer/Decline endpoint is idempotent for duplicate same-action requests and handles concurrent duplicate callbacks safely.
- [ ] Persist pending native call actions across Android process restarts and reconcile them with server state.

## Phase 3 — connect answer to Gemini Live (partially implemented)

- [x] Accepted notification actions open the active-call screen and automatically request the existing ephemeral Gemini credential.
- [x] Reuse the current Gemini Live WebSocket and PCM pipeline without changing its protocol or sample rates.
- [ ] Implement and validate Android foreground microphone service/audio routing for background and lock-screen calling.
- [ ] Add retry/recovery handling for process recreation, expired credentials, network loss, and duplicate native Answer events.

## Phase 4 — validation and Expo runtime removal

Test on a physical Android device: foreground, background, locked screen, process recreation, notification denied, microphone denied, network loss, duplicate Answer events, timeout, decline, and hang-up. Migrate reminder notifications and Expo runtime modules separately after native calling is stable.

## Non-goals / safety constraints

- This is in-app VoIP over Gemini Live, not PSTN or carrier calling.
- Do not add broad full-screen-intent or background microphone permissions without implementing and validating the corresponding Android UX and Play policy requirements.
- Do not run `expo prebuild --clean`; the checked-in Android project contains manual build fixes.
- Do not rewrite `mobile/lib/gemini-live-audio.ts` during the native calling integration.
