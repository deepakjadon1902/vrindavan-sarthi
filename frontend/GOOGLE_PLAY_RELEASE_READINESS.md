# Google Play Release Readiness — Working Draft

This checklist records source-level findings for `com.vrindavansarthi.app`. It is not a Play Console declaration or legal approval. Do not submit Data Safety answers until the operator confirms live provider settings, data retention, and the production privacy text.

## Account deletion

- In-app path: Profile → “Review deletion and submit request” → `/delete-account`.
- Public web resource: `https://vrindavansarthi.in/delete-account` (domain is the repository's configured canonical site; verify it is publicly reachable before submission).
- Privacy policy route: `https://vrindavansarthi.in/privacy` (verify public reachability and the deployed policy text).
- The public request flow uses a one-time email code. A signed-in user can submit from their profile session.
- Staff review is required for associated data. When processing begins, the backend blocks authenticated use; after approved handling it replaces direct account identity with a pseudonymous tombstone so historical references remain valid. `deletedAt` makes existing bearer tokens unusable.
- Under an approved anonymization decision, exact account-linked guest booking/modification details, direct order contact/shipping fields, support free text, and review text are scrubbed. Email OTP/OAuth transaction rows and device registrations are removed. Approved private KYC document references are deleted through the configured storage helper; an incomplete/unknown storage reference fails and remains retryable.
- Booking, payment/refund, ledger, reconciliation, webhook, property, support-state, audit, deletion-request review, provider, and backup records are not all erased automatically. Pending bookings and financial operations, open support tickets, and current partner ownership block completion. Each remaining category requires a documented owner decision; `retain` requires an owner-approved period. Do not describe a category as legally required without an approved policy.
- A processing-time promise is intentionally absent because no approved service target was found.
- The completion path passed local synthetic in-memory processor/workflow tests (16 processor/workflow tests), and the full local account-deletion/staging-guard focused group passed 29/29. The 20 scenarios in the staging plan have not run against MongoDB; no real-MongoDB account-deletion test suite is present yet. The isolated local-file adapter test is not Cloudinary verification. Before Play submission, an owner/legal reviewer must approve category rules and any retention periods, operators must verify the public URL and real provider deletion behavior in staging, and the company must ensure the operational process fulfills Play's account-deletion policy. Source code alone is not proof that those obligations are operationally met.

## Source-observed data inventory for Data Safety review

| Category | Source evidence / purpose | Collection and sharing notes | Status to confirm |
| --- | --- | --- | --- |
| Name, email, phone, address, profile image, account/authentication identifiers | User registration/profile and Google `sub`; account creation and support | Account data is stored by the backend; Google sign-in processes Google account identity; a relevant booking partner receives necessary guest contact details | Confirm every field and any optionality from production forms |
| Partner business and personal information | User partner fields: business name/type/address/contact, GST, bank payout fields, partner documents | Used for partner onboarding, verification, payout and listing operations; KYC files use configured document storage | Confirm document categories, access roles and retention by legal/operations owner |
| Booking and guest information | Booking and guest detail models; reservations and guest access | Shared with the selected property/transport/tour provider to deliver the booking | Confirm all values sent per booking type and guest checkout |
| Payment, refund and financial references | Booking payment fields, Razorpay order/payment IDs, refund and ledger models | Razorpay processes checkout; backend stores references/statuses and financial records | Confirm Razorpay checkout fields, support retention, and any other payment channels |
| Support/contact content | Contact and support ticket routes/models | Used to answer service issues and disputes | Confirm attachments, retention, and processors used in the live configuration |
| Location | Browser geolocation hook used for nearby search | Requested only when the user invokes location-based discovery and grants permission | Verify whether coordinates are transmitted/stored or only used locally in every flow |
| Camera/media | `getUserMedia`-based QR scanner | Used only while an authorized QR scanner is opened; no continuous capture is intended | Verify Android runtime prompt and confirm no image/video is uploaded by scanner flow |
| Notification/device data | Web Push subscription and notification device/delivery models | Used to deliver notifications where enabled and permission is granted | Confirm production push providers and whether Android FCM is configured |
| App activity and security events | Booking activity, authentication attempts, request/audit logs | Used for operations, fraud/security, support and dispute resolution | Confirm all log fields, retention periods and staff access |
| App interactions/preferences and session data | Zustand persisted `vvs-auth`, settings store, browser session/local storage | Website and embedded WebView session state; OAuth verifier uses Android secure storage plugin | Confirm backup/diagnostics/analytics SDK behavior for the release package |

### Data Safety answers that require operator verification

- Verify collection and sharing across the exact release APK/AAB and every included SDK/service, including hosting, database, Cloudinary, Google OAuth, Razorpay, email, and push delivery.
- Confirm whether data is encrypted in transit on every production route. The configured production API is HTTPS; verify external file and processor traffic as well.
- Confirm provider-side encryption-at-rest, deletion propagation, backups, and subprocessors. Do not infer these from application code.
- Confirm whether data is optional or required by each flow and whether collection is ephemeral.
- Confirm the exact included Android SDKs and the Play Console Data deletion responses, including the cases where data is retained for an owner-approved basis and duration.
- Confirm the public deletion resource and backend operational process delete associated user data, with any allowed retention clearly disclosed.
- Enter the Data Safety and Data deletion answers in Play Console only after the privacy owner approves the final inventory and retention language.

## Android source findings

- Application ID and namespace: `com.vrindavansarthi.app`.
- `compileSdk` / `targetSdk`: 36; `minSdk`: 24; current version: code 1, name 1.0. Current Google Play guidance requires API 36 or higher for new mobile app submissions from 31 August 2026; the configured target meets that threshold.
- Manifest includes Internet, Camera, coarse location and fine location permissions. Camera and location are used by QR scanning and nearby search; the app should request them only at point of use. The runtime permission behavior still needs device verification.
- Cleartext traffic is disabled and Android app backup is disabled to avoid restoring local auth state.
- The legacy custom-scheme JWT callback route and manifest filter are disabled. Android Google sign-in remains fail-closed unless a verified HTTPS App Link and the required matching backend configuration are supplied.
- Current Gradle release type has minification disabled and no source-controlled release signing configuration was identified. A signed AAB has not been generated.
- Existing Android launcher/adaptive icon resources are present. The high-resolution Play listing icon, feature graphic, and actual-device store screenshots must be checked/prepared separately.

## Remaining release gates

1. Have the privacy/data owner approve the data inventory, partner-data handling and retention periods without guessed durations.
2. Verify account deletion using synthetic customer and partner accounts on a disposable staging database and staging storage. Confirm exact deletion/anonymization, blocked active/financial/property cases, KYC deletion, retry, and request status. Do not use production data.
3. Verify the public, non-geofenced policy and deletion URLs, and update the admin-managed policy text in the live staging configuration to match actual behavior.
4. Confirm Google OAuth Android App Links domain ownership, `assetlinks.json`, release signing certificate fingerprints, and staging/production OAuth clients. Keep the Android OAuth feature disabled until verified.
5. Create/protect an upload keystore and configure release signing through a secret-safe local/CI mechanism; do not commit key material or passwords.
6. Build and install a signed release candidate; verify login/OTP, account deletion, booking/payment, camera/location prompts, and back/navigation on physical devices.
7. Capture Play screenshots from the actual release candidate; supply final store icon and feature graphic.
8. Complete Play Console app access, content rating, Data Safety, data deletion, target API, testing track, and review fields using verified owner responses.

## Master engineering execution — 23 November 2026

- Frontend unit tests passed **125/125** across 14 files; TypeScript passed; lint passed with **0 errors and 16 hook-dependency warnings**; website and Android-mode Vite builds passed. Android Capacitor sync passed.
- Database-free backend suites passed **326/326** across 29 files. OAuth V2 and the required-index readiness gate passed **19/19** focused tests. Backend syntax passed for 188 JavaScript files. MongoDB integration and account-deletion staging suites remain unrun because the existing Atlas target is nonempty and no disposable database is verified.
- Admin finance screens had conditional hook calls; the permission return now occurs after hooks. OAuth V2 now returns a fail-closed 503 unless its required unique and TTL indexes are present.
- A fresh Android Gradle debug build was blocked in offline mode because the Android Gradle Plugin 8.13.0 and Google Services plugin 4.4.4 are not cached. The older debug APK is not evidence for the latest frontend bundle. No release AAB or signature was produced.
- Release remains blocked by account-deletion staging/provider/legal verification, upload-key/signing confirmation, device testing, final feature graphic/screenshots, and owner-controlled Render production/worker configuration review. See `MASTER_ENGINEERING_AUDIT.md` for the architecture and remaining defect inventory.
- Dependency release blocker: backend resolves Multer 1.4.5-lts.2. Upgrade to a patched 2.x release and test the admin logo/favicon upload paths before publication; no package installation or lockfile update was performed in this run.

## Final release execution update — 23 November 2026

This update supersedes the earlier Multer and offline-Gradle findings above.

- Multer 2.5.0 and targeted same-major dependency security updates are installed; the production dependency audit reports **0 vulnerabilities**. Settings upload security tests pass **8/8**.
- Backend standard tests pass **37/37**; focused OAuth V2, index readiness, private-document, finance/bank, and upload tests pass **52/52**. These are database-free checks; no Atlas/integration tests were run.
- Frontend tests pass **125/125**; TypeScript passes; lint has 0 errors and 16 warnings; website and Android-mode builds plus Capacitor sync pass. CSS minification emits two warnings.
- Online Gradle wrapper `verifyAndroidProductionApiAssets assembleDebug` passes. Current debug APK is `android/app/build/outputs/apk/debug/app-debug.apk`, package `com.vrindavansarthi.app`, version 1.0/code 1, target SDK 36; APK v2 signature verifies. No device is connected.
- The release signing preflight fails closed because the four `VRS_UPLOAD_*` process variables are absent. No upload identity was checked and no signed AAB exists.
- Release is still **BLOCKED** by upload-key/Play certificate confirmation, account-deletion staging and policy approvals, physical-device testing, verified public privacy/deletion URLs, Play Console declarations, and final feature graphic/screenshots.

The Render production start command should be `npm start` (`node server.js`); the owner-reported `npm run dev` is the development watcher. Queue workers use the separate `npm run worker` process when enabled. No Render settings or deployment were changed.
