# Vrindavan Sarthi — Stage 2 Authentication, Backend & Functional Stabilization

**Report date:** 29 December 2026  
**Scope:** VRS-QA-001, 002, 003, 004, 005, 007, 008 and 014 only  
**Release posture:** implementation verified in local code/build/test evidence; external provider, physical-device and production-host checks remain explicitly pending.

## Guardrails

- Existing Stage 1 booking, payment, pricing, inventory, partner-integrity and RBAC changes were preserved.
- The confidential admin-access gateway was not added, exposed or disclosed.
- No production deployment, database migration, Razorpay live action, signing-key change or Play upload was performed.
- No external Google Cloud, Render, Firebase or Web Push console setting was changed.

## Implemented changes

### VRS-QA-001 — offline connectivity, images and maps

- Added a shared browser/app network state with `online`, `offline` and `backend_unavailable` states.
- Added the global non-blocking connectivity banner with a retry action.
- Added one bounded retry for idempotent `GET` requests after transient network/502/503/504 failures. POST/PUT/PATCH/DELETE requests are never automatically retried.
- Preserved the existing bounded API timeouts: 30 seconds for the website and 75 seconds for Android cold-start tolerance.
- Normalized listing-card imagery through the branded `OptimizedImage` fallback and made the hotel map show an explicit placeholder while offline or when the embed fails.
- Prevented room booking/payment initiation while the app is offline or the backend is unavailable; the existing server-side quote, idempotency and payment verification controls remain authoritative.

### VRS-QA-002 — backend cold start and readiness

- Kept `/api/health` as a liveness endpoint and `/api/readiness` as the dependency-readiness endpoint.
- Website and Android startup/read-only loads now use bounded timeout/retry behavior without replaying mutations.
- Render sleep/wake, plan, health-check and minimum-instance recommendations are recorded in report 66; hosting was not changed.

### VRS-QA-003 — Google OAuth reliability and safe errors

- Preserved OAuth V2 state, nonce, PKCE, exact callback, one-time handoff, role and Android external-browser controls.
- Changed the local V2 provider callback to the actual backend listener: `http://localhost:5001/api/auth/google/v2/callback`. The frontend handoff callback remains `http://localhost:8081/auth/google/callback`.
- Configuration/start failures now return an in-app callback error where a safe callback is configured instead of displaying raw JSON in the browser.
- Unknown login callback errors are shown as a generic customer-safe message; provider/internal details are not rendered.
- Existing Google identity, account-linking and Android eligibility rules remain unchanged.

### VRS-QA-004 — Google auth branding

- No external branding setting was changed. The exact owner/reviewer actions for Google Auth Platform Branding, Audience, origins and redirect URIs are in report 66.
- This ticket remains externally pending until the authorized Google Cloud owner verifies the consent-screen branding and production OAuth client configuration.

### VRS-QA-005 — profile picture persistence

- Customer profile selection validates PNG/JPEG/WebP, compresses to a bounded 512px image and saves immediately through the authenticated profile endpoint.
- Partner profile settings now use the same bounded image processing and save immediately.
- The backend validates both `avatar` and `profilePicture`, applies the configured image-storage normalization, and returns the saved value through `/auth/me`.
- Google profile pictures are stored on first Google registration and backfilled only when the account has no custom avatar; an existing custom picture is not overwritten.
- Website navbar, customer mobile navigation, admin panel identity area and partner panel identity area render the saved picture with an initials fallback.
- The Android flow uses the existing WebView file picker; no broad storage permission was added.

### VRS-QA-007 — partner registration visibility

- Added exact discoverable labels: `Become a Hotel Partner`, `Become a Cab Partner` and `Partner Login`.
- Links are available in the website footer, desktop account menu and mobile menu. Capacitor Android uses the same responsive React surface.
- Existing partner registration and staff-login routes are reused; no new registration or privileged route was created.

### VRS-QA-008 — completed partner onboarding checklist

- Added the server-derived `onboardingState`: `setup_incomplete`, `ready_for_submission`, `under_review`, `approved`, `live` or `correction_required`.
- Full checklist content is compacted for under-review, approved and live states.
- The complete checklist remains available for incomplete, ready-to-submit and correction-required states, so admin corrections are not hidden.
- The source remains the authoritative partner onboarding calculation and existing listing approval fields.

### VRS-QA-014 — notifications and alarms

- Preserved the existing durable notification, acknowledgement, recipient/RBAC, deduplication, device registration and alarm-expiry architecture.
- Admin and partner panel headers retain the single notifications bell with unread badge, in-panel list, acknowledgement and registered-device controls.
- Android notification channels, browser permission guidance, foreground handling and logout/session scoping remain explicit.
- The UI does not claim guaranteed delivery when FCM/Web Push is unconfigured or permissions are denied; the in-app notification history remains available.

## Verification evidence

| Check | Result |
|---|---|
| Frontend TypeScript | Passed (`npx tsc --noEmit`) |
| Frontend unit/component suite | Passed: 16 files, 147 tests |
| Backend syntax | Passed for server, auth, OAuth V2 and onboarding modules |
| Backend focused notification/readiness/Stage 1 suite | Passed: 23/23 |
| Backend Google OAuth V2 suite | Passed: 20/20 in approved local loopback test context |
| Website production build | Passed (`npm run build`) |
| Android-mode web build | Passed (`npm run build:android`) |
| Capacitor Android asset sync | Passed (`npm run cap:sync:safe`) |
| Native debug APK | Passed (`gradlew assembleDebug`) |
| ESLint | Passed with 0 errors; 16 pre-existing hook warnings remain |
| Blind local browser smoke | Passed for homepage, partner registration routes, partner login, unauthenticated admin-notifications redirect, room-not-found handling, offline banner show/clear, and mobile partner links |

## Android build evidence

- APK: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`
- SHA-256: `AD0102253398539A44F38E2767CA6A5134C46E5BE2C7A4B80CF797CE481471D1`
- APK size: 14,984,452 bytes
- This is a local debug artifact, not a release-signed or deployed build.

## Remaining release gates

1. Google Cloud owner must apply/verify the exact OAuth callback/origin and branding settings in report 66.
2. Render cold-start behavior must be observed on the deployed service; local readiness tests do not prove production wake time.
3. Physical Android testing is still required for file picking, profile persistence after restart, Google external-browser return, notification permissions/channels, background delivery and account switching.
4. FCM/Web Push delivery requires configured provider credentials and a real device/browser permission grant.
5. MongoDB and Razorpay sandbox integration remain the Stage 3 external gates from the prior handover.

