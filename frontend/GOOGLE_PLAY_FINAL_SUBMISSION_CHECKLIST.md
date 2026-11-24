# Vrindavan Sarthi — Google Play Final Submission Checklist

Status recorded 23 November 2026 from local source and build-environment inspection. This is a preparation checklist, not a Play Console submission or policy approval.

## Build and Android package

- [x] Package ID and namespace remain `com.vrindavansarthi.app`.
- [x] `compileSdk` and `targetSdk` are 36; `minSdk` is 24. Google Play requires API 36+ for new app submissions from 31 August 2026; recheck the policy when submitting: [target API policy](https://support.google.com/googleplay/android-developer/answer/11926878).
- [x] Android production builds require the validated Android Vite mode and its production API marker; API validation allows only the approved Vrindavan Sarthi HTTPS host. Website production keeps its `/api` behavior.
- [x] A clean Android build fails closed unless `VITE_API_BASE_URL` is supplied and passes the approved host/path checks. `.env.android` is present locally and ignored by Git; CI must set `VITE_API_BASE_URL` through its build environment rather than relying on that local file.
- [x] Cleartext HTTP is disabled; manifest permissions are Internet, Camera, coarse location, and fine location. Confirm camera/location prompts at point of use on devices and explain these accurately in the privacy and Data Safety answers.
- [x] Launcher/adaptive icon and splash resources exist. Store icon candidate is `public/icons/logo-512.png`; verify final artwork and small-size readability.
- [ ] Build an Android App Bundle with a verified upload key; no release signing material/configuration is present in this environment.
- [ ] Confirm final bundle metadata, signing certificate, version, target SDK, manifest permissions and Play App Signing enrollment in the Play Console workflow.
- [ ] Increase `versionCode` for each subsequent upload after the initial Play release.
- [ ] Install and test the signed release candidate on supported physical Android devices. A debug build is not a substitute.

## Signing

- [ ] Owner confirms whether an upload key already exists outside this repository. Never replace an existing key.
- [ ] If no upload key exists and this is a new Play app, create one after confirming Play App Signing setup; keep the keystore outside the repository, use a separate upload key, back up the keystore securely in two controlled locations, and store passwords in a password manager/secret store.
- [ ] Only after confirming there is no existing upload key and the destination file does not exist, use this owner-run PowerShell command. `keytool` prompts for passwords without putting them in the command line:

  ```powershell
  $keyDir = Join-Path $env:USERPROFILE 'AndroidSigning'
  New-Item -ItemType Directory -Path $keyDir -Force | Out-Null
  $uploadKey = Join-Path $keyDir 'vrindavan-sarthi-upload.jks'
  if (Test-Path -LiteralPath $uploadKey) { throw 'Keystore already exists; do not overwrite it.' }
  & 'C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot\bin\keytool.exe' -genkeypair -v -keystore $uploadKey -storetype JKS -alias vrs-upload -keyalg RSA -keysize 2048 -validity 10000
  ```

- [ ] Configure only the local/CI environment variables expected by Gradle: `VRS_UPLOAD_STORE_FILE`, `VRS_UPLOAD_STORE_PASSWORD`, `VRS_UPLOAD_KEY_ALIAS`, `VRS_UPLOAD_KEY_PASSWORD`. Do not put values in tracked files or shell history.
- [ ] Enroll in Play App Signing and keep the upload key separate from Google's app-signing key where possible: [Android app signing](https://developer.android.com/studio/publish/app-signing).

## App Link and authentication

- [x] Android Google Sign-In remains disabled in the current release configuration. Login and registration now explain that Android users can use email/password or email verification instead.
- [ ] Do not enable Android Google Sign-In until the HTTPS callback domain is owned and hosted, `assetlinks.json` matches the package ID and release signing certificate fingerprint, manifest intent filter is verified, and staging callback/exchange/replay tests pass.
- [ ] Preserve the V2 one-time code + PKCE flow. Never re-enable a JWT-bearing URL or custom-scheme authentication callback.
- [ ] Device-test email/password, email verification code, password recovery, session persistence, logout, and failure/retry paths.

## Functional release checks

- [ ] On a physical device, verify launch, splash/icon, home/search, listing details/images, booking status, account/profile, account deletion request entry point, Android back/navigation, status/navigation bars, and offline/network retry behavior.
- [ ] Exercise booking and cancellation using synthetic staging data only.
- [ ] Verify Razorpay checkout and backend payment confirmation with provider test mode only; no real charges or real customer accounts.
- [ ] Verify location permission is requested only when the user invokes nearby discovery. Verify camera permission only if the released customer app actually exposes camera/QR functionality.
- [ ] Verify external links open safely and return behavior is understandable.
- [ ] Native Firebase push is not configured in the inspected Android project (`google-services.json` is absent and the Capacitor push plugin is not listed). Do not make push delivery a listing promise; determine separately whether a user-facing Android flow requires it.

## Store listing and graphics

- [ ] Review `GOOGLE_PLAY_LISTING_DRAFT.md` with the product owner; keep claims limited to flows verified in the release candidate.
- [ ] App name: Vrindavan Sarthi. Suggested category is Travel & Local; confirm current Console selection.
- [x] Local icon candidate `public/icons/logo-512.png` is 512×512 RGBA PNG, 553,868 bytes, under 1,024 KB.
- [ ] Owner reviews icon legibility at store and launcher sizes, then uploads the approved artwork.
- [ ] Feature graphic: required, 1024×500 px, JPEG or 24-bit PNG without alpha.
- [ ] Phone screenshots: upload 2–8 genuine screenshots, PNG/JPEG up to 8 MB each, 320–3,840 px on each side, with the long side no more than 2.3 times the short side. Use actual release UI, scrub personal/payment data, and provide concise alt text. Four 1080px-or-larger phone screenshots are recommended for recommendation surfaces.
- [ ] Provide no screenshot that advertises Android Google Sign-In until it is enabled and tested.
- [ ] Add a localized preview video only if one is produced; it is optional.
- [ ] Enter a verified, monitored developer contact email/phone and any required website/contact fields in Play Console. Do not use an unmonitored placeholder.

## Privacy, deletion and Data Safety — submission blockers

- [ ] Privacy owner/legal reviewer approves the data inventory, sharing, retention, partner/KYC handling, and final policy wording.
- [ ] Verify the public privacy policy URL and deployed text from an external browser; source-defined candidate is `https://vrindavansarthi.in/privacy`.
- [ ] Verify the public account deletion request URL and end-to-end operational handling; source-defined candidate is `https://vrindavansarthi.in/delete-account`.
- [ ] Account deletion is **not cleared for submission**: local implementation tests passed, but no MongoDB integration verification was completed, no Cloudinary staging deletion was verified, retention approvals remain outstanding, and public URL/live policy verification remains outstanding. Do not claim full/instant deletion or legal retention until those checks and approvals are complete.
- [ ] Complete the Data Safety and data deletion declarations from the exact release package and every SDK/provider actually enabled, including hosting, database, Cloudinary, Google OAuth, Razorpay, email, and notification services.
- [ ] Verify encryption-in-transit and provider/backup deletion behavior; do not infer these from frontend source.
- [ ] Complete content rating questionnaire, target audience, ads declaration, app access instructions, privacy/security declarations, and any financial/payment disclosures based on actual behavior.

## Release track and review

- [ ] Confirm Play developer account and app ownership/identity details.
- [ ] Upload the signed AAB to an internal testing track first; complete any current Play Console testing requirements that apply to the developer account.
- [ ] Install via Play testing and validate the Play-delivered artifact, not only a locally sideloaded APK.
- [ ] Complete store listing, content rating, Data Safety, app access, privacy policy, account deletion, and all Console pre-launch/policy warnings.
- [ ] Request production review only after every blocker above is closed and all required owner/legal declarations are approved.

## Current owner actions before Play upload

1. Confirm or create the correct upload key and securely configure Gradle signing.
2. Run Android builds on a machine with Android SDK/JDK, then install and test a signed release candidate on real devices.
3. Close account-deletion staging verification, Cloudinary behavior, policy URL checks, and retention approval.
4. Produce the feature graphic and genuine phone screenshots; verify the app icon.
5. Complete the current Play Console disclosures and internal test track.

## Local verification recorded

- Frontend unit suite: 125 tests passed across 14 files.
- TypeScript check: passed.
- Website production build: passed; two existing CSS minifier syntax warnings remain.
- Android-mode production build and Capacitor sync: passed. The bundle contains the approved backend host and production marker. The Android API client is configured through the strict production resolver; the only generic `http://localhost` string found in bundled dependency code is Axios's Node-platform origin fallback, not the app API base URL.
- Android Gradle `verifyAndroidProductionApiAssets` and debug APK build: passed. APK metadata reports package `com.vrindavansarthi.app`, versionCode 1, versionName 1.0, min SDK 24, target/compile SDK 36, and the declared Internet/Camera/coarse-location/fine-location permissions. APK signature verification passed for the debug APK.
- Release signing verification: correctly failed closed because this session has no release-signing variables configured. No release AAB was built. Physical-device testing was not performed.

## Latest master engineering run — 23 November 2026

- Frontend tests: **125 passed / 0 failed** (14 files); TypeScript: pass; lint: pass with **0 errors / 16 warnings**; website production build: pass; Android-mode production build and Capacitor sync: pass.
- Backend database-free selection: **326 passed / 0 failed / 0 skipped** across 29 files; focused Google OAuth V2 plus index-gate tests: **19 passed**; JavaScript syntax checks: **188 passed**.
- New OAuth V2 readiness middleware checks required unique/TTL indexes before allowing the V2 route group. Missing indexes or index-inspection failures leave Google sign-in unavailable with 503.
- A fresh Gradle build was attempted offline and could not resolve uncached Android Gradle Plugin 8.13.0 and Google Services 4.4.4. No plugin download was attempted. Existing debug APK predates the latest frontend source changes; no current APK/AAB or signed release artifact is claimed.
- No MongoDB integration, staging account-deletion, payment-provider, physical-device, deployment, or Play Console verification was performed. The account-deletion and signing blockers above remain open.
- [x] Upgrade backend Multer to patched 2.5.0 and run upload regression/security tests. The settings logo/favicon upload tests pass 8/8; production dependency audit reports zero advisories.

## Final execution update — 23 November 2026

- Backend dependency audit: **0 vulnerabilities** after targeted in-major updates. Backend standard tests: **37/37**; focused OAuth V2/index, private-document, finance/bank, and upload security tests: **52/52**. No database-backed suite was run.
- Frontend: **125/125** tests; TypeScript passed; lint had 0 errors/16 warnings; website and Android-mode builds and Capacitor sync passed, with two CSS minifier warnings.
- Gradle 8.14.3 online wrapper: Android production asset validation and debug APK build passed. Current APK at `android/app/build/outputs/apk/debug/app-debug.apk`; package `com.vrindavansarthi.app`, versionCode 1, versionName 1.0, target/compile SDK 36, min SDK 24; APK signature verifies as a debug build.
- No signed AAB exists. Release signing is blocked because the four `VRS_UPLOAD_*` environment variables are absent and the existing Play upload certificate has not been verified. No ADB device was connected.
- Account-deletion staging verification, privacy/deletion URL reachability, legal retention decisions, Play Console disclosures, feature graphic, and genuine screenshots remain open. Do not submit until these are resolved.
- Owner action: set the Render production start command to `npm start` after dashboard review; separately confirm/configure the `npm run worker` service and Redis if queue jobs are enabled. No external deployment settings were changed in this run.
