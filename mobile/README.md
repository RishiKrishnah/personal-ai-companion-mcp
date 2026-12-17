# Personal AI Companion — React Native CLI

Bare React Native Android application. Expo is not part of the runtime, navigation, notifications, audio capture, or Android build system.

- Android application ID: `com.personalai.companion`
- React Native: `0.88.1`
- Navigation: React Navigation native stack
- Authentication/data: Supabase
- Push delivery: Firebase Cloud Messaging
- Local notifications: Notifee
- Live audio: `react-native-audio-api`
- Android incoming-call UI: native Kotlin activity + Firebase messaging service

## Local setup

1. Install Node.js LTS, Android Studio, Android SDK, and JDK 17.
2. Copy `.env.example` to `.env`.
3. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `COMPANION_API_URL`. Never put a Supabase service-role key or Gemini API key in the mobile app.
4. Install dependencies (the `postinstall` script applies the tested Windows CMake object-path workaround for `react-native-audio-api`):

```powershell
cd mobile
npm install
```

5. Open `mobile/android` in Android Studio if you want to use the native Gradle project directly. The debug build uses the standard per-user Android debug keystore at `%USERPROFILE%\\.android\\debug.keystore`; do not commit a keystore to Git.

6. Connect an Android device with USB debugging enabled, or start an emulator.
7. Start Metro in one terminal:

```powershell
npm start
```

8. Build and install the debug app in another terminal:

```powershell
npm run android
```

## Build APK

Debug APK:

```powershell
cd android
.\gradlew.bat assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`.

Release APK (the current signing config is a development placeholder; configure a private release keystore before distributing):

```powershell
.\gradlew.bat assembleRelease
```

Output: `android/app/build/outputs/apk/release/app-release.apk`.

## Firebase

The Firebase Android configuration is in `android/app/google-services.json` and is tied to package `com.personalai.companion`. The server-side Firebase service-account credential remains on the Render admin API. The app obtains its FCM registration token and registers it with the admin API after sign-in.

## Voice calls

Gemini Live uses a short-lived credential from the admin API. The long-lived Gemini API key must remain on the server. `AudioRecorder` captures 16 kHz mono PCM, and `AudioContext` handles 24 kHz playback. Android microphone permissions and foreground-service declarations are maintained directly in the manifest.

Full-screen incoming-call UI is a native Android implementation. Android 14+ and newer may restrict full-screen intent access based on OS policy and user settings. Telecom/ConnectionService integration and robust background call lifecycle handling still require separate implementation and physical-device testing.

## Important

- Do not run Expo commands such as `expo prebuild`, `expo run:android`, or EAS Build.
- After dependency changes, run `npm install`, not `npm ci`, until the package lock has been regenerated and committed.
- Test push receipt, lock-screen incoming UI, answer/decline, microphone capture, speaker routing, and call termination on the physical Android device.
