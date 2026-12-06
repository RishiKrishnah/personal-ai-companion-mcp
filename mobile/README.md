# Personal AI Companion — Android

The Android app is a React Native application with a checked-in native Gradle project. Open `mobile/android` directly in Android Studio to build, install, run and debug the Android application.

> **Migration status:** Android Studio / Gradle is now the primary native build path. Expo modules are intentionally retained for the existing Expo Router, audio capture and notifications integrations. This is an incremental bare-workflow migration, not a removal of those runtime dependencies. Do not run `expo prebuild --clean`: it regenerates the native project and can overwrite native Android changes.

## Requirements

- Node.js 22 (matches CI)
- JDK 17
- Android Studio with Android SDK and an Android emulator or USB-debugging-enabled device
- Android SDK platform/build tools required by the Gradle project

## Open in Android Studio

1. Clone the repository.
2. Open Android Studio.
3. Choose **Open** and select the `mobile/android` directory (not the repository root and not the `mobile` directory).
4. Allow Gradle sync to complete.
5. Select the `app` run configuration and an emulator or connected Android device.
6. Press **Run**.

The application ID is `com.personalai.companion`. The deep-link scheme is `personalai://`.

## Build from the command line

From the `mobile` directory:

```bash
npm ci
npm run android:assembleDebug
```

Install on a connected device:

```bash
npm run android:installDebug
```

The debug APK is written to:

```
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Windows users can run the same npm scripts; `scripts/gradle.js` automatically selects `gradlew.bat`. To clean the native build, run `npm run android:clean`.

For a locally signed release-variant build, run `npm run android:assembleRelease`. The current release signing configuration still uses the debug keystore and is **not suitable for Play Store distribution**. Configure a private release keystore before publishing.

## JavaScript development

The existing TypeScript screens and Expo Router routes remain unchanged. Start the Metro development server from `mobile`:

```bash
npm ci
npm start
```

The current `npm run android` command remains as a compatibility path for Expo's native run command while the migration is validated. Prefer Android Studio or the Gradle scripts above for native builds.

## Environment configuration

1. Copy `.env.example` to `.env`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and the Supabase **publishable/anon key** used by the app.
3. Set `EXPO_PUBLIC_COMPANION_API_URL` to the admin API URL.
4. Never put a Supabase service-role key or Gemini API key in the mobile app.

Android Studio builds do not automatically load values from EAS profiles. Any public `EXPO_PUBLIC_*` values needed in a locally bundled build must be present in the shell environment before Gradle bundles JavaScript, or supplied through the local environment setup used by the project.

## Native features and permissions

The Android manifest currently declares internet, microphone, audio-settings, notifications and foreground-service permissions. The app uses:

- Expo Router for the current route tree.
- `expo-audio` for microphone capture.
- `react-native-audio-api` for PCM audio playback.
- `expo-notifications` for notification integration.
- Supabase Auth and the companion API for account and reminder operations.

These dependencies are retained during the first migration phase to avoid breaking working features. Native module integration is still handled through Expo Modules Autolinking; the Android application itself is built and launched through Gradle/Android Studio.

## Gemini Live voice calls

The voice-call client uses Gemini Live over a secure, short-lived, one-use credential minted by the admin API. The long-lived Gemini API key must remain on the admin Render service.

A new native build is required after changing native dependencies or Android permissions. Expo Go cannot load `react-native-audio-api`. Test voice calls on a physical Android device with microphone permission granted.

The initial audio client streams 16 kHz mono PCM to Gemini Live and queues 24 kHz mono PCM responses. Android Telecom full-screen incoming-call UI, guaranteed background ringing and Gemini function calling for completing/postponing reminders are not yet implemented. Do not treat a push delivery ticket as proof that the device displayed an incoming call.
