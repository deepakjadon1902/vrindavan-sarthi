# Vrindavan Sarthi — Android Release Report v1.0.2

**Date:** 29 December 2026  
**Status:** **Candidate preparation blocked — no signed AAB generated**

## Version and identity

| Property | Current verified value | Proposed value |
|---|---|---|
| Application ID | `com.vrindavansarthi.app` | Preserve |
| Version name | `1.0.1` | `1.0.2`, owner approval required |
| Version code | `3` | `4`, owner/Play Console availability check required |
| Minimum SDK | `24` | Preserve unless approved |
| Target/compile SDK | `36` | Meets the current Android 16 / API 36 target requirement for new app updates from 31 August 2026, subject to Play Console validation |
| Signing | Local debug signing | Existing authorized upload key required |

Google’s current guidance requires an Android App Bundle to be signed with an upload key before Play upload, while Google Play App Signing signs the distributed APKs. See the [Android signing guide](https://developer.android.com/studio/publish/app-signing) and [target API requirement](https://developer.android.com/google/play/requirements/target-sdk).

## Existing verified artifact

- Path: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`
- Size: `14,984,452` bytes
- SHA-256: `2C1659F56AD45DF48A371A41FE20B0FF033F073DA9385ECD189138D8983E7EDA`
- Application ID: `com.vrindavansarthi.app`
- Version: `1.0.1` / code `3`
- Signing: debug only; not acceptable for Play upload
- Android asset marker: `vrs-android-production-api-v2`

This APK is suitable for controlled local/device verification only. It is not represented as a production release.

## Build and synchronization evidence

- Android-mode frontend build: passed.
- `npm run cap:sync:verified`: passed.
- Current `dist-android` asset hash matched the copied Android asset hash.
- Application ID and `webDir` matched configuration.
- Native plugin modules verified: secure storage, Capacitor App, Browser and Push Notifications.
- Gradle debug build: passed.
- Android Platform-Tools: `C:\Users\in\AppData\Local\Android\Sdk\platform-tools\adb.exe` verified; `adb devices -l` returned no devices and no AVD is configured.
- Standard `npm run cap:sync`: remains host-blocked by `uv_os_get_passwd ENOMEM`; it is not represented as successful.

## Release signing gate

The Android Gradle file deliberately requires these secure environment values for release builds:

```text
VRS_UPLOAD_STORE_FILE
VRS_UPLOAD_STORE_PASSWORD
VRS_UPLOAD_KEY_ALIAS
VRS_UPLOAD_KEY_PASSWORD
```

All four were absent in the current shell. The keystore must remain outside the repository, and no new key should be generated without owner approval. The release signing task is intentionally gated and was not bypassed.

## Play status

- Signed AAB: **Not generated**
- Play Console upload: **Not performed**
- Closed Testing — Alpha update: **Not uploaded**
- Production track: **Not touched**
- Release notes: prepared only in the Stage 4 brief; not submitted

## Required next action

After all critical Stage 4 gates pass and the release owner approves version `1.0.2` / code `4`, build the Android-mode frontend, run the verified synchronization workflow, supply the existing authorized upload signing environment, generate the release AAB, validate its application ID/version/signing identity, calculate its SHA-256, and then stop for explicit Play Console upload approval.

The VRS-QA-004 correction does not require an Android rebuild. It changes the
website Vercel routing and the backend production OAuth environment only; the
Android bundle remains unchanged until a new owner-approved release build is
requested.

