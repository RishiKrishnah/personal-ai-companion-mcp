# Personal AI Companion — Android

Expo + React Native app using the existing Supabase project. Package: `com.personalai.companion`.

## Configure

1. Copy `.env.example` to `.env`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and the Supabase **publishable** key. Never use the service-role key in the app.
3. Install dependencies with `npm install`.

## Run

```bash
npm install
npx expo start
```

## Build an installable APK

Install EAS CLI, sign in to Expo, and configure the project once:

```bash
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile preview
```

The preview profile is configured to produce an APK. Set the two public Supabase environment variables in your local environment or EAS project environment before building.

## Current Phase 1–2 scope

- Email/password Supabase Auth
- Persistent auth session
- Shared reminder list and create/complete actions
- System, light and dark theme selection
- RLS-enforced user ownership

Push notifications, background dispatch, recurring reminders and phone-call execution are not included in Phase 1–2.
