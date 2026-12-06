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

## Phase 2 — native incoming-call UI (next)

1. Add a React Native call UI bridge compatible with the pinned React Native 0.88.1 / Android toolchain and lock its dependencies in `package-lock.json`.
2. Integrate Android Telecom/ConnectionService (or a maintained CallKeep-compatible bridge) for native ringing and Answer/Decline.
3. Register the FCM token from the Android app and send it alongside the legacy Expo token to `POST /api/device/register`.
4. Add Firebase Admin FCM delivery to the backend behind an explicit provider switch. Keep Expo delivery as the fallback until device-level tests pass.
5. Make Answer handling idempotent across notification actions, native Telecom events, and app navigation.

## Phase 3 — connect answer to Gemini Live

- On an accepted call, open the custom active-call screen and request the existing ephemeral Gemini credential.
- Start microphone capture only after Android has granted the required microphone permission and the app is in a permitted foreground-service state.
- Preserve the existing Gemini WebSocket protocol, voice selection, pitch/speed controls, transcript callbacks, and `react-native-audio-api` playback.
- Do not change the server's Gemini credential contract or PCM sample rates as part of the call UI work.

## Phase 4 — validation and Expo runtime removal

Test on a physical Android device: foreground, background, locked screen, process recreation, notification denied, microphone denied, network loss, duplicate Answer events, timeout, decline, and hang-up. Migrate reminder notifications and Expo runtime modules separately after native calling is stable.

## Non-goals / safety constraints

- This is in-app VoIP over Gemini Live, not PSTN or carrier calling.
- Do not add broad full-screen-intent or background microphone permissions without implementing and validating the corresponding Android UX and Play policy requirements.
- Do not run `expo prebuild --clean`; the checked-in Android project contains manual build fixes.
- Do not rewrite `mobile/lib/gemini-live-audio.ts` during the native calling integration.
