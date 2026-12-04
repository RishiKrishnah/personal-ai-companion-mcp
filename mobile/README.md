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


## Gemini Live in-app voice calls

The voice-call client uses Gemini Live over a secure, short-lived, one-use credential minted by the admin API. The long-lived Gemini API key must remain on the admin Render service.

Native audio dependencies:
- `expo-audio` captures mono PCM microphone buffers.
- `react-native-audio-api` queues 24 kHz PCM playback through the device audio output.
- The Expo config plugins add microphone and audio foreground-service permissions.

After pulling the voice-audio branch, install the dependencies and regenerate the native development build:

```bash
npm install
npx expo prebuild --clean
npx expo run:android
```

A new native build is mandatory; Expo Go cannot load `react-native-audio-api`. Test on a physical Android device with microphone permission granted. Configure `GEMINI_API_KEY` only in the admin Render service and ensure the server model is enabled for that key.

The initial audio client streams 16 kHz mono PCM to Gemini Live and queues 24 kHz mono PCM responses. It does not yet provide Android Telecom full-screen incoming-call UI, guaranteed background ringing, or Gemini function calling for completing/postponing reminders. Do not treat an Expo push delivery ticket as proof that the device displayed the incoming call.
