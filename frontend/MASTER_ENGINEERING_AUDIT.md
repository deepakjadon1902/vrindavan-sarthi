# Vrindavan Sarthi — Master Engineering and Release Readiness

**Inspection date:** 23 November 2026  
**Scope:** Local source, tests, and build artifacts only. No production service, database, payment provider, OAuth provider, or Play Console was contacted.

## Executive status

**Verdict: BLOCKED for Play release.** Source-level and local automated checks are strong, but a signed release artifact and end-to-end operational verification are missing. Account deletion, a disposable database test environment, physical-device testing, final store graphics, and owner/legal disclosures remain release gates.

## Architecture map

| Layer | Observed implementation |
| --- | --- |
| Web/customer/partner/admin client | React + TypeScript + Vite SPA, React Router routes in `src/App.tsx`, Axios API client, Zustand stores, TanStack Query, React Hook Form/Zod. Public, customer, partner, and admin experiences share the SPA; admin routes are protected client-side and sensitive operations also require backend authorization. |
| Android | Capacitor 8 WebView application in `android/`, package `com.vrindavansarthi.app`; shared frontend screens, Capacitor App and Browser plugins, and secure-storage plugin. Android API builds require the validated production API mode. Google sign-in remains disabled on Android until the HTTPS App Link is configured and verified. |
| API | Express server in `backend/server.js`; route families cover authentication/OAuth, hotels/rooms, bookings/inventory, partners/documents, payments/orders/refunds, notifications, admin operations, rates/channels, reviews, contact, support, policies, and settings. `/api/health` is liveness; `/api/readiness` reports MongoDB and configured queue readiness. |
| Persistence | Mongoose models for users, hotels, rooms/inventory, bookings/modifications, products/orders, payments/refunds/reconciliation/ledger, notifications/devices, OAuth transactions, support, audit, account deletion, and channel management. There are 37 model files under `backend/models`. No database was connected for this report. |
| Background processing | Separate `backend/worker.js` uses BullMQ/Redis for webhook processing, refunds, payment reconciliation, booking expiry, notification delivery/recovery, and channel sync. Production operations must run the worker separately when these queued features are enabled; the API service alone does not execute worker schedules. |
| External integrations | Razorpay, Google OAuth, Cloudinary, email (Resend or SMTP), optional SMS/Twilio, web push, optional Firebase Cloud Messaging, Redis/BullMQ, and a channel-manager provider. Configuration is environment-driven; values were not inspected. |

## Important workflows traced

- **Authentication:** email/password and OTP routes are in `backend/routes/auth.routes.js`; website Google OAuth V2 starts a server-side state/nonce/PKCE transaction, validates Google identity, redirects with a short-lived one-time handoff code, then returns the application JWT only in the HTTPS exchange response body. OAuth V2 now checks its required database indexes before serving requests. Account linking remains intentionally unavailable pending reauthentication.
- **Bookings and payments:** booking APIs and inventory models handle reservation state; Razorpay order creation, signature verification, webhooks, reconciliation, and refund operations are handled server-side. Provider callbacks alone are not treated as authoritative. No live payment was attempted; runtime provider behavior remains unverified.
- **Partner documents and finance:** sensitive partner documents use authenticated document routes and private storage helpers; finance and bank information require dedicated permissions. Migration of legacy public Cloudinary references remains a staging task and was not run.
- **Account deletion:** the app and public request page feed a request/review/processing workflow. Processing is fail-closed on unresolved categories and records owner decisions. Existing local synthetic tests do not prove MongoDB transaction behavior, Cloudinary deletion, public URL availability, or legal retention policy.

## Repairs made during this execution

1. **Admin finance hook order:** moved permission-only early returns below all hooks in `src/pages/admin/AdminPayments.tsx` and `src/pages/admin/AdminPartnerPayouts.tsx`. This fixes a genuine React Rules of Hooks violation when a user's permission changes between renders.
2. **OAuth V2 index gate:** added `backend/middleware/oauthV2IndexReadiness.js` and mounted it before OAuth V2 routes in `backend/server.js`. It checks the exact unique Google subject index, unique state and handoff indexes, Android transaction uniqueness, and TTL cleanup index. Missing indexes, MongoDB disconnect, or index inspection errors return a non-sensitive 503; OAuth V2 fails closed.
3. **Lint correctness:** `frontend/eslint.config.js` ignores generated Capacitor output. URL control-character validation was retained with explicit character-code checks in OAuth validators. Best-effort cache, camera cleanup, and retry catches now state their intended fallback.
4. **Database-free booking test:** `backend/tests/dharamshala-booking-flow.test.js` now stubs its notification persistence helper and restores it after each fixture. Its confirmed-booking unit case no longer waits for a MongoDB buffering timeout.

## Verification performed

| Check | Result |
| --- | --- |
| Database-free backend suite selection (29 files; excludes Atlas/database suites) | **326 passed, 0 failed, 0 skipped**. The unrelated database-backed suites remain excluded; this result is not database verification. |
| Backend standard `npm test` | **37 passed, 0 failed, 0 skipped** after the OAuth route gate change. |
| OAuth V2 and new index-gate focused tests | **19 passed, 0 failed**. Tests use an in-memory OAuth store and injected index lists; no MongoDB connection. |
| Backend JavaScript syntax | **188 files checked, passed**. |
| Frontend Vitest | **125 passed across 14 files**. |
| TypeScript | `npx tsc --noEmit` passed. |
| Frontend lint | **0 errors, 16 hook-dependency warnings**. The two hook-order errors were fixed. Remaining warnings need review but did not fail lint. |
| Website production build | Passed; existing CSS minifier warnings about unexpected `{` characters remain. |
| Android-mode build and Capacitor sync | Passed; production API validation ran and Capacitor plugins synced. |
| Android Gradle debug rebuild | **Blocked in this run**: offline Gradle could not resolve uncached Android Gradle Plugin 8.13.0 and Google Services plugin 4.4.4. Dependencies were not downloaded. A previous debug APK exists but predates the latest frontend edits. |
| Full backend `test:all` / MongoDB integration / account-deletion staging | **Not run**: suites can use a nonempty Atlas database and no independently verified disposable database is configured. |
| Device testing, signed AAB, upload signature | **Not done**: no connected-device verification and no configured upload-key signing material. |
| `git diff --check` | Passed; Git emitted line-ending normalization warnings for existing modified files. No files were staged or committed. |

## Defect and risk inventory

### Critical / release-blocking

- A signed release AAB and verified upload key are absent. Do not replace any established upload identity.
- Account deletion has not passed disposable MongoDB and staging-storage end-to-end verification. Retention categories still require data-owner/legal approval; external privacy/deletion URLs were not checked.
- There is no verified disposable database for database-backed regression suites. The existing nonempty Atlas database was not used.
- No signed-release physical-device test was performed. Booking/payment checks must use synthetic data and provider test mode.

### High

- `backend/package.json` resolves Multer to **1.4.5-lts.2**. The two current uses are admin-only logo/favicon uploads with 1–2 MiB caps (`backend/routes/settings.routes.js`), which narrows exposure, but the version is affected by a published high-severity upload-triggered denial-of-service advisory. Upgrade to a currently patched Multer 2.x release, review API compatibility, and run upload regression/security tests before release. Dependency installation/update was not performed in this run.
- Render settings supplied by the owner list `npm run dev` as the production start command. This runs the development watcher; verify and change the production service to `npm start` (`node server.js`) through the owner-controlled Render dashboard after a separate review. No deployment settings were changed here.
- BullMQ recurring processing needs a separately configured worker service and Redis when those features are enabled. The deployed worker/service status is unknown.
- Android Gradle rebuild is blocked by missing cached build plugins in offline mode. This run did not fetch dependencies. The previous APK is not current with this execution's source bundle.
- Multer 1.x must be patched before production release; the upload handlers are admin-only and size-limited, but those controls do not fix the parser vulnerability.
- OAuth Android App Links, `assetlinks.json`, signing fingerprints, and provider OAuth clients are not verified; Android Google sign-in is disabled by design.

### Medium / low

- ESLint reports 16 hook dependency warnings across screens and timer/loader effects. They are not all proven defects; review for stale closures and race conditions before broadening this repair.
- Website build reports two CSS minifier warnings. The build still succeeds; inspect the affected CSS before a future style change.
- Store feature graphic and genuine phone screenshots are missing. Review the icon candidate at small sizes.
- Firebase Android push configuration is absent; do not promise native push delivery in the store listing.
- No load test or performance benchmark was run; scalability claims are unverified.

## Play release gates

1. Verify and deploy the reviewed backend/web candidate to an isolated staging service and database; never reuse the nonempty Atlas test database for destructive scenarios.
2. Complete account-deletion staging verification, provider file deletion, recovery/retry checks, and data-owner/legal retention approval; publish matching privacy and deletion resources.
3. Confirm production Render uses the production start command and run a separate worker service only if the queue-backed jobs are enabled.
4. Confirm the existing upload-key identity, configure secure release signing, increment version code, build and verify a signed AAB.
5. Complete physical-device testing of login/OTP, booking, cancellation, payment test mode, permissions, offline behavior, navigation, and account deletion entry point.
6. Produce approved icon/feature graphic/screenshots and complete Play Console app access, target API, content rating, Data Safety, and data-deletion declarations from verified provider behavior.

## Safety boundary

No production or staging service/database was contacted. No payment, migration, deployment, external OAuth request, or Play Console action was performed. No secret values were read or reported.

## Final release execution update — 23 November 2026

This update supersedes the earlier Multer-vulnerability and offline-Gradle status above.

- **Upload security:** backend now resolves Multer 2.5.0. Admin logo/favicon uploads use memory storage, 1 MiB/2 MiB limits, one file and no extra fields, PNG/JPEG/WebP MIME-extension checks, and content-signature checks before persistence or Cloudinary calls. Unauthorized requests are rejected before parsing. No disk temporary files are created by this path. `node --test tests/settings-upload-security.test.js` passed **8/8**.
- **Backend dependencies:** patched the audited Express-related packages and direct production dependencies in-major: compression 1.8.2, Express 4.22.3, Mongoose 8.24.7, Nodemailer 10.6.1, body-parser 1.20.9, proxy-addr 2.0.8, and qs 6.17.1. `npm audit --omit=dev --json` reports **0 vulnerabilities**.
- **Backend tests:** `npm.cmd test` passed **37/37**. The focused command covering upload security, OAuth V2/index readiness, private documents, and finance/bank security passed **52/52**. Both selections are database-free; MongoDB integration and account-deletion staging tests were not run. `node --check` passed for **63 changed/untracked backend JavaScript files**.
- **Frontend:** `npm.cmd test` passed **125/125 across 14 files**; `npx.cmd tsc --noEmit` passed; lint completed with **0 errors and 16 warnings**. `npm.cmd run build` and `npm.cmd run build:android` passed with two existing CSS minifier warnings. `npm.cmd run cap:sync` passed.
- **Android debug candidate:** the existing Gradle 8.14.3 wrapper ran online without upgrading Gradle, AGP, Capacitor, JDK, or SDK. `verifyAndroidProductionApiAssets assembleDebug` succeeded. Current APK: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Metadata: `com.vrindavansarthi.app`, versionCode 1, versionName 1.0, min SDK 24, compile/target SDK 36. `apksigner verify` passed with one debug signer. The previous APK was copied to a uniquely named temp backup before rebuild.
- **Release signing:** `verifyAndroidReleaseSigning` correctly failed closed because `VRS_UPLOAD_STORE_FILE`, `VRS_UPLOAD_STORE_PASSWORD`, `VRS_UPLOAD_KEY_ALIAS`, and `VRS_UPLOAD_KEY_PASSWORD` are not configured. No upload key identity was verified and no AAB was built. The debug certificate is not evidence of the Play upload key.
- **Device/store status:** ADB reported no connected or unauthorized device. No physical-device run was performed. A listing draft exists; feature graphic and genuine phone screenshots are not present in the checked public asset directory.
- **Render:** the repository production command is `npm start` (`node server.js`), not the owner-reported `npm run dev` watcher. `/api/health` is liveness; `/api/readiness` checks Mongo readiness and Redis configuration when required. Queue-backed recurring jobs run from the separate `npm run worker` entry point and require the configured Redis/Mongo environment. The Render dashboard and worker deployment were not changed or contacted.
- **Still blocking publication:** signed AAB and matching existing upload certificate, versionCode confirmation/increment as needed, physical-device testing, account-deletion database/provider/legal verification, public policy/deletion URL verification, Play Data Safety/content/access declarations, and final store artwork/screenshots.

No production service, production database, payment provider, Render/Vercel setting, or Play Console action was accessed or modified. No files were staged or committed.
