# Vrindavan Sarthi — Stage 3 System Integration, Android Stabilization and Final Bug Verification

**Report date:** 29 December 2026  
**Scope:** Complete Stage 3 verification for the 14 original VRS-QA tickets  
**Decision:** **Partial / blocked — not ready for Stage 4 release preparation**

## Executive summary

Stage 3 completed the safe local verification that was possible in this workspace and corrected three reproducible malformed-response render crashes found by the strict route audit:

- `TourDetail` now handles missing or malformed `includes`, `placesCovered`, `images` and phone settings safely.
- `BookingConfirmation` now treats an empty booking payload as not found and safely formats a missing payment status.
- `PartnerSetupChecklist` now rejects empty/array onboarding payloads and normalizes missing `steps` and `reminders`.

The actual route audit passed all 84 inventoried routes with zero failed routes and zero page exceptions using isolated API responses and synthetic role sessions. Frontend tests, TypeScript, lint, website build, Android-mode build, safe Capacitor synchronization and the debug APK build passed.

The release is not approved. Isolated MongoDB integration, Razorpay sandbox integration, real notification delivery, physical Android verification, deployed Render cold-start measurement and Google provider-console verification remain blocked by missing authorized environments or devices. Only 1 of 14 original tickets (VRS-QA-006) is fully closed with the applicable local evidence; the other tickets remain implemented-but-pending or blocked.

## Scope guardrails

- Existing Stage 1 and Stage 2 changes were preserved.
- The confidential administrator long-press gateway was not added, modified or disclosed.
- No production deployment, database migration, live financial transaction, release-signing change, version change or Google Play upload was performed.
- No write was made to the configured non-isolated Atlas `MONGO_URI`.

## Testing environment and safety findings

| Item | Observed value | Result |
|---|---|---|
| Host | Windows PowerShell, Node.js v24.11.1 | Available |
| Frontend development port | 8081 | Verified in local Vite run |
| Backend configured port | 5001 | Verified from local `.env` and source |
| Local frontend handoff | `http://localhost:8081/auth/google/callback` | Development-only |
| Local backend OAuth callback | `http://localhost:5001/api/auth/google/v2/callback` | Correct local listener |
| Isolated Mongo target | `PHASE_2_1_MONGO_URI` absent | Blocked before connection |
| Configured `MONGO_URI` | Atlas host outside the integration allowlist; database path not isolated | Not used for test writes |
| Local Mongo/Docker/ADB | Not available | Database/device integration blocked |

Secrets and credential values were not printed, copied into reports or included in built assets.

## OAuth verification

- Local source configuration was checked: backend listener `5001`, website handoff `8081`, and local HTTP opt-in restricted to development.
- The approved loopback run of `node --test tests/google-oauth-v2.test.js` passed **20/20**.
- The suite covered PKCE, state/nonce hashing, callback validation, one-time handoff, role restrictions, Android client binding, replay/expiry rejection, profile-picture backfill and safe provider errors.
- The default sandbox run cannot call its temporary loopback server and was not treated as an application failure.
- First-time Google login, returning login, logout/account switching with a real Google account, cancellation in the provider, Android external-browser return and production redirect configuration remain externally blocked.
- Google branding remains pending owner verification. Google’s current documentation requires exact registered redirect URIs and origin-only JavaScript origins; the owner checklist is in report 70.

## MongoDB integration

The three actual integration suites were executed and failed closed before connecting because `PHASE_2_1_MONGO_URI` is missing. The test guard correctly refused to inspect or use the configured non-isolated Atlas URI. Therefore the following remain unverified against real MongoDB: indexes, concurrent inventory allocation, booking ownership, payment-order association, expiration, notification uniqueness and legacy-record compatibility.

## Razorpay sandbox and financial integrity

Foundation and server-authoritative pricing tests from the prior stages remain passing, including amount/signature and idempotency assertions. An authorized Razorpay test-mode environment was not available for this run, so no external order, payment, webhook or reconciliation scenario was executed. The following remain blocked: rate-change quote equality, successful/failed checkout, dismiss/retry, duplicate callback, invalid signature, amount mismatch, payment-near-expiry and late-payment reconciliation.

No genuine financial transaction was initiated.

## Booking, inventory, expiration and draft recovery

Local unit/foundation evidence remains available for reservation lifecycle, payment safeguards and expiration logic. Actual database-backed concurrent booking, inventory release, 30-minute unpaid expiration, restart/retry behavior and booking-draft recovery could not be closed without the isolated Mongo target. These tickets remain release blockers rather than passing based on mocked timers or in-memory tests.

## Notification and alarm verification

The notification foundation suite remains passing at 23/23 from Stage 2. The real Mongo notification integration suite was blocked by the missing isolated target. FCM/Web Push delivery, Android channels, sound/vibration, background/terminated delivery, account switching, token rotation and physical Do Not Disturb behavior were not claimed as verified.

## Partner operational integrity

The partner registration labels/routes and onboarding-state implementation are present and included in the 84-route audit. The strict audit exercised the partner shell with a synthetic approved session and isolated empty API responses. Live partner approval, property approval, publication, suspension/rejection, operational access and post-admin-change refresh require an authenticated isolated database fixture and remain pending.

## Offline, profile and network recovery

The browser smoke verified the shared offline banner appears after an offline event and clears after an online event. Image/map fallback code, profile upload normalization and avatar surfaces are present. Physical network transitions, interrupted upload, WebView file picker, refresh/logout/restart persistence and real storage-provider behavior remain pending. Offline behavior never grants booking/payment success and mutation requests are not automatically retried.

## Full-route rendering audit

`audit-report/stage3-route-audit.json` records the final strict audit:

- **84 routes checked** from `phase8-route-inventory.csv`.
- Guest, customer, partner and administrator synthetic sessions were used according to route role.
- API calls were isolated with deterministic test responses; no production data was used.
- Mobile representative viewport: 390×844.
- **84 passed, 0 failed, 0 page exceptions.**

Two genuine empty-payload crashes were found and corrected before the final 84/84 pass.

## Capacitor and Android verification

- Standard `npm run cap:sync` was independently executed and failed on this host with `uv_os_get_passwd returned ENOMEM`.
- The existing safe synchronization workflow completed successfully, copied current Android-mode assets, updated all four Capacitor plugins and produced the expected build marker.
- `gradlew.bat assembleDebug --console=plain` completed with `BUILD SUCCESSFUL`.
- No physical device, emulator or ADB was available, so native gestures, keyboard, safe areas, TalkBack, notification delivery, picker behavior, restart/resume and external authentication/payment returns remain unverified.

## Automated verification results

| Check | Result |
|---|---|
| Frontend Vitest | **147/147 passed**, 16 files |
| TypeScript | **Passed** (`npx tsc --noEmit`) |
| ESLint | **0 errors**, 16 existing React hook warnings |
| Backend focused notification/readiness/Stage 1 suite | **23/23 passed** in prior Stage 2 evidence |
| Backend Stage 1 targeted suite | **41/41 passed** in prior evidence |
| OAuth V2 | **20/20 passed** with approved loopback access |
| Strict route audit | **84/84 passed** |
| Website production build | **Passed** |
| Android-mode build | **Passed** |
| Safe Capacitor sync | **Passed** |
| Standard Capacitor sync | **Blocked by host ENOMEM** |
| Android debug APK | **Passed** |
| MongoDB integration suites | **Blocked before connection** |
| Razorpay sandbox integration | **Blocked — authorized test environment unavailable** |
| Physical Android | **Blocked — no device/emulator/ADB** |

## Security and dependency review

The non-destructive review preserved authentication, RBAC, OAuth state/nonce/PKCE, server-side price validation, idempotency and notification recipient checks. No credentials or tokens were emitted.

Backend `npm audit --audit-level=high --json` reported 7 advisories in the installed dependency tree: 2 critical and 5 moderate, including the installed Mongoose/MongoDB-driver range and BullMQ-related transitive packages. They were recorded, not silently upgraded, because a broad dependency change would require a separate compatibility review. The frontend audit did not complete within the registry command window and is therefore not declared clean.

## Corrections implemented during Stage 3

1. `frontend/src/pages/TourDetail.tsx` — safe empty/malformed tour payload handling and array normalization.
2. `frontend/src/pages/user/BookingConfirmation.tsx` — safe empty booking payload handling and payment-status formatting.
3. `frontend/src/components/partner/PartnerSetupChecklist.tsx` — safe onboarding payload validation and array normalization.
4. `frontend/scripts/stage3-route-audit.mjs` — reproducible 84-route, role-aware strict rendering harness.
5. `audit-report/stage3-route-audit.json` — final route evidence.

All other modified application files in the worktree belong to earlier user-authorized UI/UX, Stage 1 or Stage 2 work and were preserved.

## Android artifact

- Path: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`
- SHA-256: `2C1659F56AD45DF48A371A41FE20B0FF033F073DA9385ECD189138D8983E7EDA`
- Size: 14,984,452 bytes
- Application ID: `com.vrindavansarthi.app`
- Version name/code: `1.0.1` / `3`
- Minimum SDK: 24
- Target/compile SDK: 36
- Signing: local debug signing only
- Source marker: `vrs-android-production-api-v2`
- Build command: `gradlew.bat assembleDebug --console=plain`

## Final readiness verdict

**Stage 3 implementation status: Partial / blocked.** The local application and debug artifact are stable under the executed checks, and the strict route audit is complete. The application is **not ready for Stage 4** because material financial, database, provider-delivery, physical-device and standard-sync evidence remains unavailable. Stop here pending owner-provided isolated credentials/environment and device evidence; do not deploy or upload.

## Stage 3 continuation update

The continuation pass added a safe local-Mongo option to the integration guard and verified that it rejects local targets unless all explicit isolation controls are present. The local guard smoke passed; no Mongo daemon was available, so no database connection or write was attempted.

### Exact owner actions now required

1. **MongoDB:** choose one approved target. For local testing, start a disposable MongoDB daemon bound only to `127.0.0.1:27018` and run this in the backend test shell:

   ```powershell
   $env:PHASE_2_1_MONGO_URI = 'mongodb://127.0.0.1:27018/VrindavanSarthi'
   $env:PHASE_2_1_ALLOW_LOCAL_MONGO = 'true'
   $env:PHASE_2_1_LOCAL_CONFIRMATION = 'VrindavanSarthi-local-isolated'
   ```

   The daemon must use a disposable data directory, no production credentials, no remote bind and no application `MONGO_URI`. Alternatively provide an Atlas URI for the exact allowlisted host/database in the current guard. After that action, rerun all five `*.integration.test.js` suites.

2. **Razorpay:** replace the current local key classification with authorized test-mode credentials only: `RAZORPAY_KEY_ID` must begin with `rzp_test_`, alongside the matching test `RAZORPAY_KEY_SECRET` and a test webhook secret configured in the Razorpay test dashboard. Keep all three server-only. The current local key is classified as a live prefix, so no provider call was made.

3. **Google OAuth:** the owner must confirm the production HTTPS backend callback, website handoff, authorized origins, consent branding and Android App Link domain/fingerprint in Google Cloud. Android OAuth must remain disabled until the exact domain and Play App Signing fingerprint are verified.

4. **Notifications:** FCM and Web Push configuration values are present and parse-valid without sending anything. Provide one synthetic authorized partner/admin device and one approved browser subscription, then run the test-push flow while recording foreground/background/permission/channel results. Do not use a real production recipient.

5. **Android:** connect the allocated phones with USB debugging enabled, provide `adb devices -l` output and run report 69 against the APK fingerprint recorded above. No device test is claimed yet.

### Continuation verification

- Safe Capacitor sync plus post-sync verification passed: current asset hash matched `dist-android`, application ID and `dist-android` webDir matched, and all four native plugin modules were present.
- All five outstanding Mongo-backed integration files were executed; each failed closed at the safe-target preflight because no target was configured. No test attempted a database connection.
- FCM private-key parsing and Web Push VAPID parsing passed locally; provider delivery was not attempted.
- Standard `cap sync` remains host-blocked by `uv_os_get_passwd ENOMEM`; the verified equivalent is now available as `npm run cap:sync:verified`.
