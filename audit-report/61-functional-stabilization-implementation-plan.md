# VRS Functional Stabilization — Stage B Implementation Plan

**Prepared during:** Stage A investigation  
**Date:** 29 December 2026  
**Status:** Proposed plan only — not authorized or implemented  
**Platforms:** Website, Capacitor Android app, backend worker and operational panels

## 1. Purpose and guardrails

This plan converts the Stage A findings into independent, reviewable implementation stages. It is not an authorization to start them. No source, database, authentication/RBAC rule, payment calculation, version, signing setting, provider configuration, or deployment was changed while preparing this document.

Every stage must preserve the approved VRS-ENH-002 UI/UX modernization. Business, financial and authorization behavior must be changed only through explicit acceptance criteria and regression evidence. Use staging/sandbox accounts and Razorpay test mode; never test by modifying production records or making a live charge.

The confidential VRS-ENH-001 gateway is outside this plan. Its location and implementation must not be changed or disclosed.

## 2. Cross-stage operating rules

1. Create a clean implementation branch from the owner-approved baseline; do not mix unrelated dirty-worktree changes.
2. Capture a baseline test run and a database/configuration snapshot in an authorized non-production environment before each stage.
3. Keep server authority for role, quote, availability, payment, expiry and notification eligibility.
4. Add observability before changing a lifecycle: correlation ID, state transition, retry, provider response class and worker outcome. Do not log secrets, access tokens, card data, full OAuth responses, or notification tokens.
5. Prefer idempotent, reversible changes. Migrations/reconciliation jobs require dry-run output and explicit approval before write mode.
6. Each stage has its own acceptance gate. A passing unit suite cannot substitute for the required provider, worker, device or role-authorized manual test.
7. Stop and request owner direction when a policy choice below is not approved.

## 3. Decisions requiring project-owner approval

| Decision | Why it is required | Recommended decision to confirm |
|---|---|---|
| Canonical public domains and Google callback set | Exact OAuth redirect validation makes every scheme/host/path significant. | One explicit web callback per environment plus a deliberate Android handoff/callback; remove obsolete entries only after inventory. |
| Google provider branding/support identity | Consent-screen name/logo/domain are provider-controlled. | Use the approved Vrindavan Sarthi identity and verified domain. |
| Partner state policy | Account, hotel, cab, public listing and operational access currently have separate fields. | Approve the state matrix before code or data reconciliation. |
| Rate-change behavior | A price may change between page load, booking and payment. | Requote before payment and require explicit customer confirmation on material change. |
| Unpaid hold duration | QA-012 states a 30-minute hold, while Dharamshala has distinct existing timers. | Confirm 30 minutes for ordinary room bookings and preserve separate Dharamshala rules. |
| Draft/privacy policy | Durable drafts may retain PII and guest access state. | Decide retention, fields, guest recovery, account binding, clear-on-completion and consent copy. |
| Notification urgency | Sound/vibration and repeated alarms affect staff operations and user experience. | Define critical events, retry window, duplicate policy and acknowledgment expectations. |
| Standard Capacitor runtime exception | Safe sync is successful but standard sync is host-blocked. | Prefer supported runtime/host resolution; approve a temporary exception only with equivalent native verification. |
| Physical device matrix | Hardware/OEM behavior cannot be inferred from browser simulation. | Assign the eight phones/testers and a sign-off owner. |
| Release acceptance | Functional and native evidence is not currently complete. | Keep P0/P1 gates mandatory; accept P2 only with a dated follow-up owner. |

## 4. Stage map

| Stage | Scope | Main defects | Depends on | Exit artifact |
|---|---|---|---|---|
| B0 | Test contracts, telemetry and clean harness | All | Owner authorization | Baseline, fixtures, state/amount/expiry contracts |
| B1 | Availability and OAuth | QA-002, QA-003, QA-004 | Domains, provider access | OAuth matrix and readiness/cold-start report |
| B2 | Offline and resource resilience | QA-001 | B0 | Network-transition test report |
| B3 | Profile media identity | QA-005 | Storage/provider policy, device access | Profile persistence report |
| B4 | Partner state integrity | QA-007, QA-008, QA-009 | Owner state policy | State matrix, dry-run reconciliation and authorization report |
| B5 | Quote/payment integrity | QA-011 | B4 listing policy, finance approval | Server/UI/provider amount equality report |
| B6 | Booking expiry/reconciliation | QA-012 | Worker/Redis, hold policy, B5 | Expiry boundary and inventory/reconciliation report |
| B7 | Draft/recovery/idempotence | QA-013 | B5/B6 and privacy decision | Refresh/resume/idempotence report |
| B8 | Notification/alarm delivery | QA-014 | Worker/Redis, provider credentials, devices | Delivery matrix and alarm report |
| B9 | Android/native and route proof | Native blocker, strict audit, physical evidence | B1–B8 stable enough for device tests | APK/native/physical/route evidence package |
| B10 | Release candidate regression | All | B0–B9 | Owner release decision |

## 5. Detailed implementation stages

### B0 — Establish contracts, observability and isolated test harness

**Objective.** Make the remaining investigations reproducible without changing business behavior.

**Likely files/components.** Test fixtures and helpers under `backend/tests/` and frontend test utilities; route/state schemas where already established; worker health/readiness instrumentation; audit documentation. Avoid changing UI layouts.

**Work.**

- Freeze the current baseline commit and record the existing dirty-tree boundary.
- Build a sanitized staging data set with customer, hotel partner, cab partner, admin, approved/pending/correction/rejected states, rooms, inventory, rates, bookings, payment holds and notification devices.
- Define a typed scenario matrix for partner status, booking status, payment state, quote version and notification state.
- Add correlation IDs and structured, secret-free transition logs where necessary.
- Add deterministic test clocks or dependency injection for 30-minute expiry and OAuth transaction expiry; do not add production bypasses.
- Add test-only provider stubs for Razorpay/Google/FCM/Web Push.

**Dependencies.** Owner authorization, sanitized data, CI/runtime access, no production credentials.

**Acceptance criteria.** Each P0 scenario can be reproduced from a clean environment with an expected state transition and evidence filename; baseline tests still pass.

**Regression tests.** Existing frontend 147-test suite; focused backend suites (44 + 22 + 37); new contract/fixture tests.

**Rollback.** Remove only test instrumentation/fixtures or revert the isolated test branch; no production data is touched.

### B1 — Readiness, cold start, OAuth availability and provider identity

**Objective.** Make supported authentication available and trustworthy in each environment without weakening OAuth security.

**Likely files.** `backend/server.js`; readiness/config helpers; `backend/routes/googleOAuthV2.routes.js`; legacy auth route only where still supported; `frontend/src/lib/oauth.ts`, `oauthHandoff.ts`, `androidOAuthV2.ts`; login/callback error surfaces. Google Cloud and Render/Vercel environment configuration are external dependencies, not source defaults.

**Work.**

- Inventory the active OAuth client IDs and exact callback URLs per local, staging and production environment.
- Owner approves canonical web and Android callback/handoff design.
- Align provider console and deployment environment values exactly, including `/api`, port, scheme and host.
- Add a friendly unavailable/retry UI while retaining safe server-side error correlation.
- Verify liveness versus readiness and configure platform monitoring against the approved readiness contract; measure cold start rather than assuming a five-minute ping is sufficient.
- Keep state, nonce, PKCE, one-time transaction, role eligibility, callback expiry and account-linking controls unchanged.
- Configure provider consent branding/support identity and verified domain after owner approval.

**Dependencies.** B0, Google Cloud access, Render/Vercel access, authorized test accounts, owner domain decision.

**Acceptance criteria.** Fresh web and Android sign-in complete in every supported environment; redirect mismatch and missing-config cases fail safely; cancel/retry/account switch work; no raw JSON is shown to ordinary users; readiness and cold-start measurements are attached; Google page shows approved identity.

**Regression tests.** Exact callback matrix; PKCE/state/nonce replay; provider error; timeout/retry; duplicate callback; account linking; role restrictions; health/readiness 200/503; no secret logging.

**Manual tests.** Fresh browser, private window, Android browser handoff, app resume, provider cancel, network loss during callback, first request after service sleep.

**Rollback.** Restore prior provider environment values and frontend error presentation; do not accept a rollback that disables state/PKCE or expands redirect allowlists.

### B2 — Offline connectivity, stale data and resource fallback

**Objective.** Make network loss understandable and safe on website and Android without claiming booking/payment success.

**Likely files.** Shared API/reachability utilities; `HotelDetail.tsx`; `OptimizedImage.tsx`; `ImageCarousel.tsx`; discovery/detail loading/retry components; map presentation component.

**Work.**

- Define online/offline/reconnecting/stale/error states and copy.
- Add a shared connectivity observer and request/reachability coordinator.
- Deduplicate retries and revalidate stale price/availability before mutation.
- Use stable branded image and map fallbacks; keep address text available when the map cannot load.
- Instrument offline mutation attempts without storing sensitive payloads.

**Dependencies.** B0, owner copy approval, deterministic network-failure fixtures, device network access.

**Acceptance criteria.** Offline detail/listing shows a clear state, preserves safe loaded content with stale labeling, retries once restored, and never creates a duplicate booking/payment. Images and map never expose raw browser errors in the intended UI.

**Regression tests.** Browser online/offline events, DNS/404/image failures, iframe failure, retry deduplication, stale quote revalidation, mutation blocking, reconnect.

**Manual tests.** Wi-Fi/airplane transitions, slow network, Android WebView, map/image failure, back navigation and restore.

**Rollback.** Feature-flag only the new presentation/reachability layer if available; keep server-side validation unchanged and remove the flag after evidence.

### B3 — Profile media, Google photo precedence and avatar synchronization

**Objective.** Make user-selected images and Google-provided images persist consistently across profile, navbar, bottom nav, website and Android.

**Likely files.** `Profile.tsx`; `authStore.ts`; `Navbar.tsx`; `CustomerMobileNav.tsx`; partner profile settings; `api.ts`; `auth.routes.js`; `User.js`; `userSerialization.js`; media normalization/storage helpers.

**Work.**

- Reproduce the current picker/upload failure on an authorized device before changing the flow.
- Establish field precedence: custom upload over Google backfill; one explicit clear/update behavior.
- Ensure server serialization and client state use the same selected avatar after save and refresh.
- Verify asset URL/CORS/cache behavior and Android storage update after restart.
- Keep content-type, size, ownership and storage validation; do not accept arbitrary unsafe URLs.

**Dependencies.** B0, media storage decision, device access, Google test account, owner decision on `avatar` versus `profilePicture` semantics.

**Acceptance criteria.** A device image saves, survives refresh/restart, appears in profile/navbar/customer bottom nav/partner surfaces as intended, Google photo appears when no custom photo exists, custom replacement wins, logout/account switch shows the correct user, and avatar-only update does not reset partner verification.

**Regression tests.** Media validation, serialization, cache-busting, store persistence, Google backfill, custom precedence, clear/re-upload, account switch and partner status preservation.

**Manual tests.** Android picker/camera if supported, cancel, invalid/large image, offline, restart, website and Android.

**Rollback.** Revert only avatar presentation/storage changes; retain existing database fields and avoid destructive media cleanup until a separate approved migration exists.

### B4 — Canonical partner approval and onboarding state

**Objective.** Eliminate contradictory approval, listing and operational-access states while preserving historical records.

**Likely files.** `backend/utils/partnerApproval.js`; `partnerOnboarding.js`; `partner.routes.js`; `middleware/auth.js`; `booking.routes.js`; hotel/cab models/serializers; `PartnerDashboard.tsx`; `PartnerSetupChecklist.tsx`; partner/customer listing guards.

**Work.**

- Obtain owner policy matrix before implementation.
- Define separate canonical concepts for account approval, hotel approval, cab approval, public publishability and operational authorization.
- Centralize transition/derivation logic and call it after hotel/cab approval, correction, rejection and resubmission.
- Re-check current authorization server-side for protected partner routes and public listing/booking gates.
- Expose one explicit onboarding state enum so the dashboard never treats 13 setup steps as approval.
- Build a dry-run contradiction report; review counts and sample records; write reconciliation only after approval.
- Add audit events and preserve historical booking/financial ownership.

**Dependencies.** B0 and owner policy; staging snapshot; admin/partner/customer accounts; QA-008 and later B5 listing policy.

**Acceptance criteria.** Every state in the approved matrix yields the intended dashboard, checklist, route authorization, public listing and booking outcome; cab/hotel/correction paths synchronize; direct URL and account switching remain protected; dry-run reconciliation shows no unapproved mutation; historical bookings are unchanged.

**Regression tests.** State matrix, concurrent transitions, route guards, public availability, submission/resubmission, correction/rejection, suspension, account switch, audit events, reconciliation idempotence.

**Manual tests.** Admin status transitions and customer/partner views on website and Android, refresh/restart, direct routes and old bookings.

**Rollback.** Use a reversible feature flag for new derivation/guard behavior; keep old fields for audit; restore read behavior only if authorization safety is not weakened. Do not roll back by re-approving records blindly.

### B5 — Server quote, display and Razorpay amount integrity

**Objective.** Ensure every customer/staff/provider amount comes from the same server-authoritative quote.

**Likely files.** `RoomTypeDetail.tsx`; booking store/detail/receipt components; `booking.routes.js`; `payment.routes.js`; `bookingPayable.js`; quote/rate utilities; payment reconciliation/webhook code.

**Work.**

- Define quote response fields, currency/paise rounding, rate version and expiry.
- Return the server quote from booking creation and display those fields rather than relying on an independent client recomputation.
- Revalidate quote/rate/availability before creating or reusing a payment order; show a clear repricing confirmation when required.
- Keep server-side order/verify/signature/capture/inventory/hold checks and add equality assertions across receipt/admin/partner serialization.
- Add mismatch telemetry and reconciliation without changing historical financial records.

**Dependencies.** B0/B4, finance owner, Razorpay test credentials, staging rate updates, approved repricing policy.

**Acceptance criteria.** Under every tested rate/tax/fee/advance/full-payment combination, customer summary, booking money fields, Razorpay test order, verification, receipt, admin and partner views agree exactly; stale client totals cannot change server amount; mismatches fail safely and are auditable.

**Regression tests.** Rate changes at page/booking/order stages; rounding; multiple nights/rooms; taxes/fees; order reuse; payment mismatch; expired hold; webhook duplicate; receipt/panel equality; idempotence.

**Manual tests.** Authorized staging partner price update while customer page is open, then complete test-mode order and compare all artifacts. Never use real money.

**Rollback.** Retain the prior server-authoritative amount guard; roll back only presentation/quote-version changes if needed. Never roll back to trusting client totals.

### B6 — Unpaid hold expiry, inventory release and late-payment reconciliation

**Objective.** Make the approved unpaid-hold policy deterministic across API, worker, provider and panels.

**Likely files.** `bookingExpirationJobs.js`; `worker.js`; `reservationLifecycle.js`; payment routes/reconciliation; admin/partner booking reads; customer/booking detail status components; queue/Redis config.

**Work.**

- Confirm ordinary-room versus Dharamshala hold policy.
- Enable and monitor the production-like worker/scheduler; validate Redis configuration and restart behavior.
- Use a test clock or safe staging time control for the boundary, not a production bypass.
- Ensure atomic expiry releases inventory, operational panels exclude expired actionable work while admin retains audit/reconciliation visibility, and late captured/unknown payments create reconciliation records.
- Keep Pay Later rules separate and explicit.

**Dependencies.** B0/B5, owner policy, Redis/worker access, Razorpay test provider, staging inventory.

**Acceptance criteria.** Unpaid booking expires at or after the approved boundary, never before it; inventory is released once; duplicate sweep/worker restart is safe; captured/unknown late payment is reconciled; partner/admin/customer views agree; Pay Later remains valid.

**Regression tests.** Boundary, clock skew, duplicate workers, provider absent/failed/captured/unknown, late webhook, inventory locks, panel filtering, Pay Later and reconciliation idempotence.

**Manual tests.** Abandon checkout, restart worker, inspect all panels/inventory, inject provider events in test mode and verify audit trail.

**Rollback.** Pause the new scheduler only through an owner-approved operational switch while retaining synchronous hold checks; do not disable expiry without recording the incident and risk acceptance.

### B7 — Draft recovery, refresh continuity and idempotent booking intent

**Objective.** Preserve safe user progress and prevent duplicate booking/payment side effects across refresh, restart, retry and tabs.

**Likely files.** `RoomTypeDetail.tsx`; `BookingDetail.tsx`; `bookingStore.ts`; booking routes/model/idempotency/access-token helpers; Android resume handling.

**Work.**

- Owner approves draft fields, retention, guest recovery and account binding.
- Separate local draft from server-created pending booking in the data model and UI.
- Persist only the minimum safe draft metadata; use a durable, user/guest-scoped resume token for a created booking if approved.
- Rehydrate after refresh/restart, then revalidate availability, quote, terms and expiry before resuming.
- Persist/reuse idempotency key across safe retries and make server conflict behavior explicit; handle two tabs and account changes.
- Clear/expire drafts after completion, cancellation, logout or TTL.

**Dependencies.** B0, B5 quote contract, B6 expiry contract, privacy decision, guest access policy.

**Acceptance criteria.** Refresh at every step and Android process resume restore the intended safe progress; created bookings resume rather than duplicate; stale/expired drafts prompt cleanly; account switching cannot reveal another user’s draft; repeated submit produces one booking/hold/order.

**Regression tests.** All refresh/resume points, guest/authenticated, two tabs, duplicate clicks, network retry, account switch, stale draft, rate/availability change, payment cancel and expiry.

**Manual tests.** Hard refresh, browser restart, Android background/kill/resume, slow network, back/forward, payment cancel/retry, customer/partner/admin counts.

**Rollback.** Disable durable draft restoration while leaving existing server idempotency and expiry guards active; never delete drafts or bookings as a rollback shortcut.

### B8 — Push, audible alarm, recovery and notification trust

**Objective.** Prove that partner/admin booking alerts are durable, correctly scoped and usable on supported devices.

**Likely files.** `BookingAlarmManager.tsx`; partner/admin notification screens; service worker/native push setup; `notification.routes.js`; `notificationDelivery.js`; queue/worker and event producers.

**Work.**

- Verify FCM/Web Push configuration and delivery telemetry in staging.
- Test permission grant/deny, Android channel importance/vibration, browser permissions, token rotation/revocation, foreground/background/terminated and locked-screen behavior.
- Validate deep links through role guards; preserve in-app history and recovery when push fails.
- Define critical event retry, duplicate, expiration and acknowledgment policy.

**Dependencies.** B0, worker/Redis, provider credentials, physical devices/OEM matrix, owner urgency/sound policy.

**Acceptance criteria.** Authorized test event reaches intended device or durable in-app history, no wrong-user delivery occurs, critical alarm behavior matches policy, acknowledgment/recovery is idempotent, and device/token errors are observable without exposing tokens.

**Regression tests.** Device ownership, deterministic delivery, retries, invalid token, acknowledgment, expiry, deep-link authorization, duplicate jobs and worker restart.

**Manual tests.** Android foreground/background/terminated/locked, permission denial, sound/vibration, two devices, web browser, partner/admin events.

**Rollback.** Disable only the unproven native delivery channel while retaining in-app operational history and explicit staff warning; never silently claim push is active.

### B9 — Capacitor, Android native verification and strict route audit

**Objective.** Remove or formally bound host/tooling uncertainty and produce real-device evidence.

**Likely files/scripts.** `frontend/scripts/cap-sync-safe.cjs`; `frontend/package.json`; Capacitor/Android generated assets and native resources; route-audit harness under the existing audit scripts/evidence workflow. Do not change package/version/signing in this plan.

**Work.**

- Reproduce standard `npm run cap:sync` on the current host with resource capture.
- Test the supported Node/Capacitor runtime on a clean checkout/clean process; compare standard and safe sync output.
- Verify assets, plugin registration, manifest, resources, Gradle build and APK contents after sync.
- Run the strict route audit against a clean preview/production build with route-level timeouts, traces and settled lazy chunks; avoid the inherited 8081/HMR session.
- Install the recorded debug APK on assigned phones; verify package/version/fingerprint and execute the prioritized physical checklist.

**Dependencies.** B1–B8 sufficiently stable, clean host or owner-approved exception, Android devices/ADB, route-audit owner.

**Acceptance criteria.** Standard sync passes or an owner-approved exception has equivalent output proof; native build/runtime checks pass; every inventoried route has a stable result or documented defect; physical checklist contains real PASS/FAIL/BLOCKED evidence for navigation, keyboard, TalkBack, scaling, landscape, resume/restart, auth, profile, booking presentation, partner and admin.

**Regression tests.** Android unit/lint/debug build; frontend 147 tests; route fixture and strict audit; native plugin smoke; APK fingerprint/identity.

**Manual tests.** All eight phone allocations from the physical checklist.

**Rollback.** Preserve the prior known debug APK and safe-sync artifacts; do not alter signing/version/package to hide a sync failure.

### B10 — Release-candidate regression and owner decision

**Objective.** Establish one coherent release evidence package and obtain explicit approval.

**Work.**

- Run all existing automated suites plus every stage-specific test.
- Re-run the 84-route inventory, key screenshots and relevant responsive checks without changing approved UI design.
- Re-run full P0/P1 state, payment, expiry, draft, notification, OAuth and physical matrices.
- Verify no source, config, database, version or signing changes outside the approved diff.
- Produce a final blocker register with links to evidence, known limitations and owner acceptance for any P2 item.

**Acceptance criteria.** No P0 remains open; P1 items have PASS evidence or documented owner-approved risk acceptance; physical/native/sync/route evidence is attached; financial/authorization assertions in the release register pass; deployment approval is explicit and separate from Stage B implementation authorization.

**Rollback.** Use the previous release candidate and preserve the evidence; do not deploy a partially verified build.

## 6. Verification matrix by requested defect

| Defect | Automated closure | Manual closure | Required owner sign-off |
|---|---|---|---|
| QA-001 | Connectivity, stale, image/map, retry and mutation-safety tests | Android/browser network transition | Offline copy and stale-data policy |
| QA-002 | Readiness/retry/cold-start tests | Real deployed wake cycle | Liveness/readiness/monitoring contract |
| QA-003 | Callback/security/config matrix | Web + Android provider flow | Canonical callbacks/domains |
| QA-004 | Client mapping/secret-safety checks | Google consent screen | Brand/support identity |
| QA-005 | Media/store/precedence/restart tests | Device picker/profile/nav surfaces | Avatar field/media policy |
| QA-007 | Link/query/role tests | Website/Android discoverability | CTA labels/placement |
| QA-008 | State enum/checklist matrix | All onboarding states | State vocabulary |
| QA-009 | Approval/route/listing matrix | Admin/partner/customer role flows | Canonical partner policy |
| QA-011 | Quote/order/record equality | Staging rate-change checkout | Repricing/finance policy |
| QA-012 | Expiry/provider/inventory/reconcile tests | Worker and panel lifecycle | Hold duration/Pay Later |
| QA-013 | Refresh/resume/idempotence matrix | Browser/Android restart and retry | Draft privacy/retention |
| QA-014 | Delivery/retry/token/deep-link tests | Device/OEM push/alarm matrix | Urgency/sound/retry policy |

## 7. Explicit non-goals until separately authorized

- No UI redesign or broad token rewrite.
- No change to the administrator long-press gateway.
- No production database repair or migration.
- No live payment, payout, ledger, refund or settlement action.
- No weakening of OAuth state/nonce/PKCE or admin/partner route guards.
- No version, package, signing, Play Console, Vercel, or Render deployment change.
- No automatic start of B0–B10.

## 8. Stage A stopping point

This plan is ready for review. It does not begin Functional Stabilization Stage B. Implementation may start only after the project owner explicitly authorizes the selected stages and resolves the decisions in Section 3.
