# Vrindavan Sarthi — Stage 4 Final Release Readiness Report

**Date:** 29 December 2026  
**Stage:** 4 of 4 — final release preparation  
**Decision:** **BLOCKED — do not deploy or upload**

## Executive decision

Stage 4 local release-readiness work is consolidated, but the project is not release-ready. The source and debug artifact have strong local evidence, while mandatory database, payment, provider-delivery, external OAuth, physical-device, signing and production-compatibility gates remain open.

No production database was changed, no live payment was attempted, no deployment was made, no version was changed, and no Google Play release was uploaded.

## Verified baseline

| Area | Evidence | Result |
|---|---|---|
| Frontend regression | 16 files, 147 tests | Passed |
| TypeScript | `npx tsc --noEmit` | Passed |
| ESLint | 0 errors, 16 existing React hook warnings | Passed with warnings |
| Backend focused suite | Notification/readiness/Stage 1 coverage | 23/23 passed |
| Stage 1 targeted suite | Booking/payment/partner integrity | 41/41 passed |
| Google OAuth V2 | Isolated loopback suite | 20/20 passed |
| Strict route audit | Established route inventory | 84/84 passed |
| Website build | Production Vite build | Passed |
| Android-mode build | `npm run build:android` | Passed |
| Capacitor | `npm run cap:sync:verified` | Passed |
| Android debug artifact | APK generated and hashed | Passed |
| Standard Capacitor CLI | `npm run cap:sync` | Blocked by host `uv_os_get_passwd ENOMEM` |
| MongoDB integration | Five suites executed | Safely blocked before connection |
| Razorpay sandbox | Test provider calls | Not run; authorized test environment unavailable |
| Notification delivery | FCM/Web Push delivery | Not run; synthetic recipients unavailable |
| Physical Android | ADB/device evidence | Blocked; SDK ADB works by absolute path but no device/AVD is available |

The final QA matrix remains the authoritative ticket-by-ticket record: [68-stage3-final-qa-closure-matrix.csv](68-stage3-final-qa-closure-matrix.csv). Only **VRS-QA-006** is fully verified; the other 13 original tickets retain pending or blocked acceptance evidence.

## Original QA closure count

**Fully verified:** 1 / 14  
**Implementation evidence present but final acceptance incomplete:** 8 / 14  
**Blocked by external, database, payment or device evidence:** 5 / 14

The count is not inflated by combining overlapping automated suites. Browser rendering and route evidence are not treated as provider, database or physical-device proof.

## Release gates still open

### Isolated MongoDB

No `mongod` executable was available and no service was listening on the required isolated port. The five integration suites failed closed at the target guard; they did not connect or write data. The approved local option remains:

```powershell
$env:PHASE_2_1_MONGO_URI = 'mongodb://127.0.0.1:27018/VrindavanSarthi'
$env:PHASE_2_1_ALLOW_LOCAL_MONGO = 'true'
$env:PHASE_2_1_LOCAL_CONFIRMATION = 'VrindavanSarthi-local-isolated'
```

The daemon must be disposable, bound only to `127.0.0.1`, use an independent data directory, contain synthetic records only, and not share the application `MONGO_URI`.

### Razorpay

The local key is classified as a live-prefix key. No provider request was made. The payment gate requires private test-only values with a `rzp_test_` key, matching test secret and test webhook secret, followed by synthetic booking tests for amount, signature, duplicate callback, expiry and inventory consistency.

### Google OAuth

The local OAuth V2 suite passed 20/20. External Google Cloud branding, redirect/origin verification, approved-account login and Android App Link verification remain owner tasks. Android OAuth remains fail-closed until the confirmed HTTPS domain and Play App Signing fingerprint are available. Google requires the registered redirect URI to match the request exactly; see the [official web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server).

### FCM and Web Push

FCM private-key parsing and Web Push VAPID parsing passed locally. No notification was sent. Delivery requires one synthetic authorized Android recipient and one approved browser subscription, with foreground/background/locked-screen, permission, channel, tap, token-rotation and duplicate-event evidence.

### Physical Android

Android Platform-Tools are installed at `C:\Users\in\AppData\Local\Android\Sdk\platform-tools\adb.exe`. `adb version` returned 1.0.41 and `adb devices -l` returned no attached devices. No Android Virtual Device is configured. The PATH issue is therefore bypassed with a verified absolute path, but customer, partner, administrator, notification, file-picker, TalkBack, restart and network-transition acceptance cannot be claimed without a device.

### Machine environment resolution

The host inspection found no `mongod`, `mongosh`, Docker, MongoDB Windows service or MongoDB executable outside PATH. Ports 27017 and 27018 are closed. No MongoDB installation was made because installing system software requires owner authorization and a chosen approved distribution; no production or valuable local database was touched.

The current backend environment is explicitly local development configuration:

- `GOOGLE_OAUTH_V2_CALLBACK_URI=http://localhost:5001/api/auth/google/v2/callback`
- `GOOGLE_OAUTH_V2_WEB_CALLBACK_URL=http://localhost:8081/auth/google/callback`
- `FRONTEND_BASE_URL=https://vrindavan-sarthi.vercel.app`
- `GOOGLE_OAUTH_ANDROID_CALLBACK_URL`: unset

These values were inspected, not changed. Android OAuth remains disabled until the owner confirms the exact HTTPS App Link callback and Play App Signing certificate association.

### Release signing and production compatibility

The source currently has no release signing environment variables. The available artifact is debug-signed only. The worktree is not clean:

- Branch: `release/android-1.0.1-internal`
- HEAD: `aea5ba5` (`fix(android): resolve startup authentication and splash screen regression`)
- Release commit/tag: not prepared

No production Mongo target, backup verification, migration dry run, hosting deployment identifier, Play Console version availability or owner-approved rollback window was supplied.

## Stage 4 blocker-resolution update

The verified Capacitor equivalent is accepted for this host and is not treated as an unresolved release-process blocker:

```powershell
cd F:\vrindavan-sarthi\frontend
npm run cap:sync:verified
```

It verifies current Android assets, the `com.vrindavansarthi.app` application ID, `dist-android` web directory and all required native plugin modules. The original standard CLI `uv_os_get_passwd ENOMEM` limitation remains documented and was not falsely marked fixed.

## Final go/no-go

**NO-GO.** Stage 4 remains blocked. The next permitted actions are owner-provided isolated test infrastructure, authorized provider/device evidence and explicit release-signing/deployment approval. No Stage 5 or additional development stage is created.

