# HIRA AI — Native Android App

The native Android client is built with Java and XML in the `android/` folder.

## Build locally

Requirements: JDK 17, Android SDK platform 35, and Gradle 8.9.

```bash
cd android
gradle assembleDebug
```

APK output: `android/app/build/outputs/apk/debug/app-debug.apk`

GitHub Actions builds the debug APK on Android project pushes and manual workflow dispatch. Download the `hira-ai-debug-apk` artifact from the workflow run.

## Connect the backend

The Android app calls `POST /api/chat` on the HIRA AI backend. Set the Gradle property `HIRA_API_BASE_URL` to the deployed HTTPS backend origin when building:

```bash
gradle -PHIRA_API_BASE_URL=https://your-api.example.com assembleDebug
```

Never put provider API keys in the Android app. Provider credentials remain server-side.

The APK can be built before backend deployment, but AI chat requests remain unavailable until an HTTPS backend URL and server-side provider credentials are configured.
