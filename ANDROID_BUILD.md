# HIRA AI — Native Android App

The native Android client is built with Java + XML in `android/`.

## Build locally

Requirements: JDK 17, Android SDK platform 35, and Gradle 8.9.

```bash
cd android
gradle assembleDebug
```

APK output: `android/app/build/outputs/apk/debug/app-debug.apk`

## Connect the backend

The Android app calls `POST /api/chat` on the HIRA AI backend. Set the Gradle property `HIRA_API_BASE_URL` to the deployed HTTPS backend origin when building:

```bash
gradle -PHIRA_API_BASE_URL=https://your-service.onrender.com assembleDebug
```

For GitHub Actions, add a repository variable named `HIRA_API_BASE_URL` under Settings → Secrets and variables → Actions → Variables. Set it to the HTTPS origin only, without a trailing slash or `/api/chat`, then run the APK workflow.

Never put AI provider API keys in the Android app. Provider credentials remain server-side.

The app can be installed before the backend is connected, but AI chat requests will not work until the backend URL and provider credentials are configured.
