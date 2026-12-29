# VRS Functional Stabilization — Stage A Root-Cause Audit

**Project:** Vrindavan Sarthi Enterprises  
**Audit date:** 29 December 2026  
**Scope:** Investigation and release-blocker analysis only  
**Platforms:** Website and Capacitor Android application  
**Related initiative:** VRS-ENH-002 UI/UX modernization  
**Decision:** Do not approve production release from this evidence alone.

## 1. Scope control and conclusion

This report is the Stage A investigation requested in the stabilization brief. No application source, authentication/RBAC rule, payment calculation, database record, version, signing configuration, deployment, Google Play configuration, or confidential administrator gateway was changed while preparing it. The approved eight-phase UI/UX modernization remains preserved.

The current evidence supports the following conclusion:

> The modernized presentation layer is substantially verified, but functional production readiness is not established. The highest-risk gaps are partner-state consistency, server/UI price agreement, unpaid booking expiry, booking recovery/idempotence, OAuth environment correctness, notification delivery proof, and absent physical Android evidence.

The audit distinguishes three states:

| Evidence label | Meaning |
|---|---|
| **Confirmed in source** | The repository contains a control or implementation relevant to the issue. This is not proof that the deployed flow works. |
| **Observed/reproduced** | The behavior was seen in the supplied closed-testing evidence or a current runtime probe. |
| **Open / not closed** | The issue remains release-relevant because live, role-authorized, provider, device, or end-to-end evidence is missing. |
| **Suspected** | A cause is supported by code/configuration and flow tracing, but needs an isolated reproduction before implementation is approved. |
| **Blocked** | The required external system, device, account, or clean environment was not available. |

## 2. Evidence baseline

### Repository and runtime

- Branch: `release/android-1.0.1-internal`.
- The working tree was already dirty with prior modernization and stabilization artifacts. Those changes were preserved; this audit adds only the three Stage A reports.
- Local API probe: `http://localhost:5001/api/health` returned HTTP 200; `http://localhost:5001/api/readiness` returned HTTP 200 in the available environment.
- Local frontend probe: `http://localhost:8081/` returned HTTP 200. The 8081 port was already in use by the existing development session, so no session was stopped or replaced.
- The local backend environment contains `PORT=5001`, `FRONTEND_BASE_URL=https://vrindavan-sarthi.vercel.app`, a legacy Google redirect URI for the Render host, `GOOGLE_OAUTH_V2_CALLBACK_URI=http://localhost:8081/api/auth/google/v2/callback`, and no `GOOGLE_OAUTH_ANDROID_CALLBACK_URL`. Secrets and credential values were not exposed in this report.
- Local `BOOKING_EXPIRATION_ENABLED=false`; the code defaults this to true only when `NODE_ENV=production`, and the worker must be running for scheduled expiration.

### Existing modernization evidence

The Phase 8 and master reports establish:

- 84 route patterns inventoried.
- 278 fixture-driven viewport checks passed with zero recorded failures.
- 14 fresh key screenshots completed with zero unexpected page errors.
- Frontend suite: 16 files and 147 tests passed.
- Website build, Android-mode build, Android unit tests, lint and debug APK assembly passed.
- Safe Capacitor synchronization passed.
- Standard Capacitor synchronization remained blocked by `uv_os_get_passwd returned ENOMEM`.
- The strict lazy-route completion audit reached a 600,000 ms browser/Vite HMR harness timeout.
- No physical Android device, emulator, or ADB session was available.

The fixture and screenshot evidence is presentation evidence. It does not prove a real database, provider, payment, push-notification, authorization, network-transition, device, or booking lifecycle.

### Targeted backend evidence

- `critical-logic-stabilization.test.js`, `booking-ux-payment-reliability.test.js`, `controlled-remediation.test.js`, and `dharamshala-booking-flow.test.js`: 44 focused tests passed.
- Production startup/preflight and post-remediation checks: 22 tests passed.
- Payment reconciliation, notification foundation, and queue foundation checks: 37 tests passed.
- The full OAuth V2 test file did not finish as a clean integration proof in this environment; configuration-focused localhost/HTTPS tests passed, while the wider run encountered environment/test-harness failures and remained open. It must not be reported as a passing OAuth flow.
- The current frontend package has no `typecheck` script. A direct `npm run typecheck` invocation therefore reports a missing script, not a TypeScript compile failure. Phase 8 recorded TypeScript as passed using its earlier command.

## 3. Defect summary

| Defect | Current determination | Primary release concern |
|---|---|---|
| VRS-QA-001 | Open; source has local fallbacks, but no central connectivity state or offline end-to-end proof | Misleading stale/error state; poor recovery; raw provider/network errors |
| VRS-QA-002 | Open; availability/cold-start issue is environment-dependent | Login and API flows fail during service wake-up |
| VRS-QA-003 | Suspected configuration mismatch plus missing Android callback; open | Google sign-in unavailable or returns raw provider/backend errors |
| VRS-QA-004 | Open; provider branding configuration not verified | Trust and supportability during sign-in |
| VRS-QA-005 | Open; upload path exists, persistence/synchronization not physically verified | Profile identity is inconsistent across surfaces/restarts |
| VRS-QA-007 | Open; links exist in current source, discoverability not live-verified | Partner acquisition and existing partner access |
| VRS-QA-008 | Open; compact checklist branch exists, role/state E2E not proven | Misleading onboarding completion status |
| VRS-QA-009 | Release-blocking; state model has multiple independent gates | Incorrect access, listing visibility, or operational status |
| VRS-QA-011 | Release-blocking; server payment amount is protected, UI agreement is unproven | Incorrect displayed/charged amount or financial dispute |
| VRS-QA-012 | Release-blocking until worker and 30-minute lifecycle are proven | Stale holds, inventory interference, late-payment ambiguity |
| VRS-QA-013 | Release-blocking; only partial session draft exists | Duplicate/incomplete bookings after refresh or interrupted payment |
| VRS-QA-014 | Open; durable notification architecture exists, device/provider delivery is unproven | Missed partner/admin booking action |

## 4. Detailed issue investigations

### VRS-QA-001 — Offline connectivity, broken images and map errors

**Original reported behavior.** With mobile internet disabled on a hotel detail screen, gallery thumbnails broke, Google Maps exposed a raw `net::ERR_NAME_NOT_RESOLVED`, there was no clear offline message, and already loaded data was not clearly marked stale.

**Current reproducibility.** The closed-testing behavior is credible and remains open. The browser fixture audit intentionally used isolated responses and did not simulate a real connectivity transition. No physical Android/WebView run was available. Therefore this is not closed by the 278 viewport passes.

**Expected / actual.** The expected result is a coherent offline or degraded-state message, preserved already-loaded content with a stale indicator, retry/reconnect behavior, an image placeholder, and a branded map fallback. The current source has per-component behavior but no proven application-wide connectivity state. A map iframe `onError` fallback exists in `HotelDetail.tsx`, but browser/WebView iframe DNS failures do not reliably produce a React `onError` event. `OptimizedImage.tsx` has a placeholder fallback. Neither proves the reported network transition is handled consistently.

**Evidence-supported root cause or suspicion.** There is no central `navigator.onLine`/`online`/`offline` subscription or backend reachability coordinator in the reviewed frontend. Error handling is distributed across page-level fetches and image/map components. This makes the UI dependent on the exact failure mode of each resource and allows stale data to look current. The raw map error can originate inside the remote iframe and bypass the React fallback.

**Affected frontend files.** `frontend/src/pages/HotelDetail.tsx`; `frontend/src/components/shared/OptimizedImage.tsx`; `frontend/src/components/shared/ImageCarousel.tsx`; listing/card components; page-level API loading and retry states; shared API/error utilities as selected during implementation.

**Affected backend files/endpoints.** No backend defect is proven. Relevant read endpoints are the hotel, room type, and discovery endpoints registered in `backend/server.js`; `/api/health` and `/api/readiness` are relevant to reachability/readiness messaging. No new endpoint is justified until the owner approves the connectivity contract.

**Database impact.** None for the presentation correction. Cached data must not overwrite newer server data after reconnect; no schema change is currently justified.

**Proposed correction.** Add a shared connectivity/reachability state with explicit online, offline, reconnecting, and stale-data semantics; preserve last successful data where safe; provide retry with request deduplication; make images use a stable branded placeholder; replace the external map frame with a branded address/map-unavailable surface when it cannot load. Keep ordinary navigation usable offline and never fabricate availability or prices.

**Security/financial implications.** Offline UI must not imply that a booking, payment, approval, or inventory update succeeded. A retry must not duplicate mutations. Stale prices/availability must be marked and revalidated before booking or payment.

**Regression risks.** Overly broad offline state can hide a single endpoint failure; retry storms and duplicate requests can overload the API; a map fallback must remain accessible; image fallback must not cause layout shift or obscure error telemetry.

**Required automated tests.** Simulate `offline`/`online` transitions; failed discovery/detail requests; stale-data banner; image 404/DNS failure; map frame failure; retry deduplication; mutation rejection while offline; reconnect revalidation.

**Required manual tests.** Android Wi-Fi-to-airplane-mode transition on detail/listing/booking screens; slow 2G/3G-like network; image and map failures; restore network and retry; verify no duplicate booking/payment.

**Dependencies.** Product copy for stale/offline states, test API with deterministic failures, and device/network access.

**Release impact.** P1 for discovery and trust; P0 if offline presentation can permit a mutation to appear successful or use stale financial data.

### VRS-QA-002 — Render backend cold start

**Original reported behavior.** After inactivity, Google Sign-In or another first request showed a Render wake-up screen or failed before the service became ready. A five-minute UptimeRobot `/api/health` monitor was proposed as mitigation.

**Current reproducibility.** The current local service answered health/readiness, but that cannot reproduce Render sleep/wake behavior. The Phase 8 report records this issue open. No production or staging wake-cycle measurement was authorized.

**Expected / actual.** The expected behavior is a bounded, user-readable loading/retry path while the API becomes ready, followed by a normal request. The actual reported behavior is provider/auth or API interruption during wake-up, with inconsistent user feedback depending on the caller.

**Evidence-supported root cause or suspicion.** This is primarily a deployment/runtime availability issue, not a UI-only issue. `server.js` exposes `/api/health` as an unconditional 200 response, while `/api/readiness` performs a readiness check and API middleware may return 503 when Mongo is disconnected. A monitor calling only `/api/health` may keep the process reachable but does not prove database/queue readiness. The exact Render service policy, sleep settings, and monitor behavior were not available in the repository.

**Affected frontend files.** `frontend/src/lib/api.ts` and auth/OAuth callers; shared loading/error/retry UI; route-level login and Google Sign-In screens.

**Affected backend/deployment files.** `backend/server.js`; `backend/config/readiness.js` or its current readiness helpers; Render service/health-check configuration outside the repository; OAuth start/callback routes when the request is the first wake-up request.

**Affected endpoints.** `/api/health`, `/api/readiness`, auth endpoints, and Google OAuth start/callback endpoints.

**Database impact.** None from monitoring. Readiness must not claim healthy while required database state is unavailable.

**Proposed correction.** Define and document liveness versus readiness; configure the platform health check against the intended endpoint; measure cold-start and readiness latency; add bounded client retry with a clear message and no duplicate auth transaction; alert on repeated 5xx/timeouts. Do not use an uptime monitor as a substitute for readiness or for a worker/Redis health check.

**Security/financial implications.** Auth retries must preserve state/nonce/PKCE transaction safety and must not create repeated bookings/orders. A false health signal can hide payment/notification worker failure.

**Regression risks.** Changing health semantics can make the platform restart a service repeatedly or cause monitors to fail; unbounded retries can amplify an outage.

**Required automated tests.** Readiness 200/503 transitions; client retry budget; auth transaction remains single-use across retry; timeout/error copy; worker health reporting.

**Required manual tests.** Cold Render service, first anonymous API request, first login, first Google start, callback after wake, and worker/Redis availability during the same window.

**Dependencies.** Render service access, monitoring owner, agreed readiness contract, and non-production OAuth credentials.

**Release impact.** P1; P0 if a cold-start retry can create duplicate auth/booking/payment mutations.

### VRS-QA-003 — Google OAuth availability

**Original reported behavior.** Google Sign-In sometimes returned the raw backend JSON `{"success":false,"error":"oauth_unavailable"}`. A retry could work.

**Current reproducibility.** The supplied screenshot is a direct reproduction of the raw response. A current local V2 start probe reached Google and used the backend-configured redirect URI. The full OAuth integration suite did not provide a clean pass in this workspace. The issue remains open.

**Expected / actual.** A configured web or Android user should receive a valid Google authorization request, return through the registered callback, and receive a safe application error only when the provider or configuration is unavailable. The actual path can expose a raw JSON error and, in the supplied evidence, Google returned `redirect_uri_mismatch`.

**Evidence-supported root cause or suspicion.** The local environment has an exact redirect mismatch risk: backend V2 uses `http://localhost:8081/api/auth/google/v2/callback`, while the Google Cloud screenshot showed a localhost V2 URI without `/api` (`http://localhost:8081/auth/google/v2/callback`). The environment also has no `GOOGLE_OAUTH_ANDROID_CALLBACK_URL`, while the backend deliberately treats Android callback configuration as optional/unavailable. OAuth V2 code performs strict exact callback validation, which is correct but makes the provider-console mismatch immediately blocking. The raw `oauth_unavailable` response is likely the route’s deliberate configuration error path, but the exact failing deployment value still requires environment confirmation.

**Affected frontend files.** `frontend/src/lib/oauth.ts`; `frontend/src/lib/oauthHandoff.ts`; `frontend/src/lib/androidOAuthV2.ts`; login/auth callback pages.

**Affected backend files.** `backend/routes/googleOAuthV2.routes.js`; legacy Google route in `backend/routes/auth.routes.js`; OAuth config/readiness helpers.

**Affected endpoints.** `/api/auth/google/v2/start`; `/api/auth/google/v2/callback`; frontend `/auth/google/callback`; legacy `/api/auth/google` routes where still exposed.

**Database impact.** OAuth transaction/state storage and user account linking are involved. No schema change is indicated. Failed transactions must expire and must not partially link an account.

**Proposed correction.** Choose one canonical callback set per environment and platform; make provider-console entries exactly match scheme, host, port, path, and `/api` segment; configure a deliberate Android callback/handoff; map unavailable configuration to a friendly retry page without hiding server telemetry. Keep state, nonce, PKCE, one-time transaction, account role, and session checks unchanged.

**Security/financial implications.** Never relax exact redirect validation, disable PKCE/state, or accept arbitrary callback URLs to “make login work.” Incorrect account linking or token leakage is a critical security risk.

**Regression risks.** Web and Android may accidentally share the wrong callback; legacy and V2 routes may diverge; a friendly error page can conceal an actual misconfiguration if correlation logging is not retained.

**Required automated tests.** Exact callback matrix for local web, deployed web, and Android; missing callback configuration; mismatch rejection; state/nonce/PKCE replay; provider error; account-role eligibility; callback expiry and retry.

**Required manual tests.** Fresh browser with no cookies, repeated cancel/retry, configured Google account, Android browser handoff, app resume, and account switching. No production account or token should be copied into evidence.

**Dependencies.** Project-owner approval of canonical domains/callbacks; Google Cloud OAuth client access; Render/Vercel environment access; authorized test accounts.

**Release impact.** P0 for any supported sign-in surface that returns unavailable or invalid-request errors.

### VRS-QA-004 — Google authentication branding

**Original reported behavior.** The Google provider page displayed `vrindavan-sarthi-gla3.onrender.com` instead of a recognizable Vrindavan Sarthi identity.

**Current reproducibility.** The supplied screenshot establishes the reported behavior. The repository does not control all provider consent-screen branding, and no fresh provider-console verification was performed.

**Expected / actual.** The expected provider screen uses the approved application name, logo, support identity, and verified domain where Google permits it. The actual screen exposes an infrastructure hostname, which weakens trust and creates support confusion.

**Evidence-supported root cause or suspicion.** OAuth consent branding/client configuration and authorized-domain verification are managed in Google Cloud, not solely by React/Express. The callback host and OAuth client association may still be tied to the Render hostname. This is a provider configuration issue until the active client and consent screen are verified.

**Affected frontend/backend files.** No functional source file is proven as the root cause. OAuth client-id/environment selection in `frontend/src/lib/oauth.ts` and backend OAuth config is relevant only to ensure the intended Google client is used.

**Affected endpoints.** OAuth start/callback routes, but no API contract change is needed.

**Database impact.** None.

**Proposed correction.** In the approved Google Cloud project, configure the recognizable product name/logo/support contact and verify the production domain; ensure the application uses the intended client ID in each environment. Do not copy secrets into source or reports.

**Security/financial implications.** Brand mismatch increases phishing/support risk but must not be “fixed” by weakening OAuth validation.

**Regression risks.** Changing consent configuration can move the app into Google verification/testing states or change the allowed test-user set.

**Required automated tests.** Assert environment-to-client mapping and callback allowlist; no secrets in bundles/logs.

**Required manual tests.** Provider page in local/staging/production, recognized app name/logo, test-user access, cancel/error flows, and account-linking identity.

**Dependencies.** Owner approval of product/support identity and Google Cloud project access.

**Release impact.** P1 trust blocker; P0 if the branding change also reveals the wrong OAuth client or consent scope.

### VRS-QA-005 — Profile picture upload and persistence

**Original reported behavior.** The profile camera/upload control did not work; the exact failure stage was unknown.

**Current reproducibility.** Source inspection shows a working-looking web file flow, but no physical Android picker/camera/restart proof exists. The Phase 8 tracker remains open. The current implementation only displays `user.avatar` on the customer profile page, while partner settings also use `profilePicture`/`avatar`.

**Expected / actual.** A selected device image should compress, save through the authenticated profile API, update the profile page, customer navbar, customer mobile bottom navigation, partner/admin profile surfaces where applicable, survive refresh/restart, and fall back safely if the image cannot load. The actual closed-test result was non-working; current source cannot establish whether the failure was picker, WebView data URL, upload/storage, state propagation, or stale session data.

**Evidence-supported root cause or suspicion.** `Profile.tsx` uses a hidden file input and canvas compression, then calls `updateProfile({ avatar: dataUrl })` and `refreshMe()`. `auth.routes.js` validates and normalizes `avatar`; `authStore.ts` maps/persists it, including an Android-specific storage update. Navbar and customer bottom-nav components already attempt to render `avatar || profilePicture`. The remaining risk is end-to-end: Android file picker/WebView data URL, external asset URL resolution, image load failure, profile state propagation, and distinction between Google-provided `avatar` and user-uploaded avatar. The supplied mobile screenshot showing an initial rather than a picture is therefore not disproven by source.

**Affected frontend files.** `frontend/src/pages/user/Profile.tsx`; `frontend/src/store/authStore.ts`; `frontend/src/components/layout/Navbar.tsx`; `frontend/src/components/layout/CustomerMobileNav.tsx`; partner profile settings; `frontend/src/lib/api.ts` asset URL resolution.

**Affected backend files/endpoints.** `backend/routes/auth.routes.js` `PUT /api/auth/me`; `backend/models/User.js`; `backend/utils/userSerialization.js`; image normalization/storage helpers.

**Database impact.** `User.avatar` and, for partner profile metadata, `User.profilePicture`; external media storage references may be created. Existing references must be retained or cleaned according to the project’s media policy.

**Proposed correction.** Run an authorized device trace first. Then define one precedence rule: explicit user-uploaded photo wins over Google photo; Google photo backfills only when no custom image exists; update/clear is atomic; the same serialized user is used by profile, navbar, bottom nav, partner and admin surfaces. Verify secure image limits, origin/CORS, cache invalidation, restart persistence, and removal behavior.

**Security/financial implications.** Profile media is personal data. Enforce authenticated ownership, content type/size validation, safe storage, and no arbitrary remote URL injection. It does not affect payment, but stale identity can mislead staff.

**Regression risks.** Large base64 requests, broken external Google URLs, stale browser cache, Android storage race, and partner status reset on profile updates. The existing backend intentionally resets partner verification status when verification fields change; avatar-only updates must not do so.

**Required automated tests.** File type/size/compression; API validation and normalization; serialized avatar/profilePicture; store update and restart cache; navbar/bottom-nav precedence; Google photo backfill without overwriting custom photo; clear/re-upload; partner status unchanged for avatar-only update.

**Required manual tests.** Android picker, camera if supported, cancel, large/invalid image, offline upload, refresh, cold restart, Google-created account photo, custom replacement, logout/account switch, website and Android profile/navbar/bottom-nav.

**Dependencies.** Authorized device, media storage configuration, CORS/cache verification, and a decision on whether profile photos are stored in one field or distinct display/business fields.

**Release impact.** P1 identity/UX blocker; not a payment blocker, but required before claiming profile functionality complete.

### VRS-QA-007 — Partner registration visibility

**Original reported behavior.** “Become Hotel/Stay Partner,” “Become Cab Partner,” and “Existing Partner Login” entry points were not prominent enough.

**Current reproducibility.** Current source contains the three footer links and a navbar partner registration entry. This is source evidence of availability, not a live discoverability/viewport proof across website and Android. The tracker remains open because the original complaint is about prominence and flow, not only route existence.

**Expected / actual.** The expected state is discoverable, correctly labelled entry points leading to partner registration or partner login, with the selected business type preserved. The actual status in closed testing was low visibility or unclear access.

**Evidence-supported root cause or suspicion.** The routes are present in `Footer.tsx`, `Navbar.tsx`, `Login.tsx`, and `Register.tsx`, but placement, mobile menu reachability, and query-parameter behavior need live review. There is no evidence of a backend role bypass: registration accepts only `user` or `partner`, and partner registration requires the relevant policy/document flow.

**Affected frontend files.** `frontend/src/components/layout/Footer.tsx`; `frontend/src/components/layout/Navbar.tsx`; `frontend/src/pages/Login.tsx`; `frontend/src/pages/Register.tsx`; Android/customer navigation surfaces.

**Affected backend files/endpoints.** `backend/routes/auth.routes.js` registration and login routes; partner onboarding endpoints.

**Database impact.** Partner registration creates a pending partner account and may store documents/business fields. No data change is authorized in Stage A.

**Proposed correction.** Validate a compact, high-visibility partner CTA hierarchy on desktop, mobile menu, footer, and Android shell; preserve `role=partner` and business type query values; keep existing server role constraints and pending approval.

**Security/financial implications.** Visibility changes must not grant approval, partner route access, or payout capability. Document uploads remain protected.

**Regression risks.** Duplicate CTAs, incorrect query parameters, customer registration accidentally entering partner flow, and reduced public navigation space.

**Required automated tests.** Link destination/query preservation, role selection, route guard, registration API role allowlist, and mobile menu visibility.

**Required manual tests.** Anonymous website and Android at 320–1440px; new hotel partner, cab partner, existing partner login, back navigation, validation and consent.

**Dependencies.** Owner-approved CTA labels/order and a non-production partner test account.

**Release impact.** P2 discoverability issue unless partner acquisition is a launch-critical channel.

### VRS-QA-008 — Completed onboarding checklist behavior

**Original reported behavior.** After all 13 onboarding steps were complete, the dashboard still showed the full checklist/instructions.

**Current reproducibility.** Current source has a compact branch: `PartnerSetupChecklist.tsx` returns an “Onboarding complete” or “Listing approved” state when the API says `isApproved` or `awaitingReview`. `PartnerDashboard.tsx` still renders the component on every dashboard load. No authorized live account with the exact completed/pending/approved combinations was available, so the tracker remains open.

**Expected / actual.** The expected behavior is a concise completed/under-review/approved state with only useful next actions; the full checklist should not imply missing work after completion. The actual status is not established against the live data contract.

**Evidence-supported root cause or suspicion.** The 13-step calculation and the approval state are different concepts. `calculatePartnerOnboardingStatus()` can report all setup steps complete while approval remains pending. The compact UI depends on `isApproved`/`awaitingReview`, so a stale user status, property status mismatch, or API failure can return the full checklist even when the user believes setup is complete. This is a state-contract ambiguity, not proof that the UI branch is absent.

**Affected frontend files.** `frontend/src/pages/partner/PartnerDashboard.tsx`; `frontend/src/components/partner/PartnerSetupChecklist.tsx`; partner onboarding API client/state.

**Affected backend files/endpoints.** `backend/utils/partnerOnboarding.js`; `backend/routes/partner.routes.js` `/api/partner/onboarding-status` and `/api/partner/submit-property`; admin approval routes.

**Database impact.** Reads `User`, `Hotel`, `RoomType`, `RoomUnit`, `partnerSubmitted`, `approvalStatus`, and `status`; submission updates property and notification state.

**Proposed correction.** Define an explicit state enum (`setup_incomplete`, `ready_to_submit`, `under_review`, `approved`, `correction_required`, `rejected`) from one server response; render exactly one state; include a timestamp/source label and a safe retry on stale response. Do not derive approval solely from client step count.

**Security/financial implications.** A completed checklist must not imply approval or listing availability. Only backend approval and route authorization may control operations.

**Regression risks.** Hiding required corrections, treating a draft as approved, or creating a status loop between property and account state.

**Required automated tests.** All 13-step combinations; submitted/pending/approved/correction/rejected; API failure/retry; stale user status; mobile compact and full states.

**Required manual tests.** Authorized partner accounts for incomplete, ready, submitted, pending, approved, correction, rejected, hotel and cab cases, after refresh and account switch.

**Dependencies.** Owner-approved status vocabulary and canonical approval policy from QA-009.

**Release impact.** P1 operational clarity; escalates to P0 if UI exposes privileged actions or listing live state incorrectly.

### VRS-QA-009 — Conflicting partner approval and booking access

**Original reported behavior.** Screenshots showed contradictory states: partner approved, property pending, dashboard 100%/13 of 13/listing live, while a booking page was locked or the account was pending.

**Current reproducibility.** The inconsistency is structurally reproducible from current source paths even without changing data: account status, property approval/status, cab approval/status, and booking access are maintained by different rules and routes. A live account matrix was not authorized, so the exact production record remains unverified. This is the most important authorization/state-integrity finding.

**Data flow and evidence.**

1. `calculatePartnerOnboardingStatus()` reads the partner and associated hotel/rooms and computes a 13-step setup state.
2. `syncPartnerAccountStatus()` sets `User.partnerStatus` to approved only when an approved active/published hotel exists; otherwise it generally returns pending, or correction-required for that request.
3. Admin hotel status updates call `syncPartnerAccountStatus()`.
4. Admin cab status updates set cab approval/status but do not call the same account synchronizer.
5. The correction-request route updates a hotel to `correction_required`/inactive but does not visibly call the synchronizer.
6. `authorize('partner')` gates partner routes on `req.user.partnerStatus === 'approved'`.
7. Public room-type booking checks the hotel’s `approvalStatus === 'approved'`; it does not independently require the owner’s current partner account state.
8. Partner dashboard UI uses `user.partnerStatus` for booking access and separately renders onboarding/property summaries.

This permits evidence-supported divergence: an approved property can be bookable while the partner account is not operationally authorized, a cab approval can fail to synchronize account state, or a correction can leave a previously approved account until another path changes it. The correct business policy must be confirmed before implementation.

**Expected / actual.** Expected: one canonical, auditable state determines what the partner may operate, what is publicly bookable, and what the dashboard reports; property and account status are consistent or explicitly differentiated. Actual: multiple independent fields and partial synchronization create contradictory combinations.

**Affected frontend files.** `PartnerDashboard.tsx`; `PartnerSetupChecklist.tsx`; partner booking/listing pages; customer room/property availability and booking screens; route guards.

**Affected backend files.** `backend/utils/partnerApproval.js`; `backend/utils/partnerOnboarding.js`; `backend/routes/partner.routes.js`; `backend/middleware/auth.js`; `backend/routes/booking.routes.js`; hotel/cab models and serialization.

**Affected endpoints.** `/api/partner/onboarding-status`; property submission; admin hotel/cab approval/status routes; correction-request route; partner bookings and operational routes; public room-type booking and availability routes.

**Database impact.** `User.partnerStatus`, `Hotel.approvalStatus`, `Hotel.status`, cab approval/status, `partnerSubmitted`, and downstream booking/inventory visibility. A repair must be idempotent and must not silently rewrite historical booking ownership or financial records.

**Proposed correction.** First approve the policy matrix. Then implement one server-side derivation/synchronization service used by every approval, correction, rejection, resubmission, hotel, and cab path; make protected routes re-check current authorization; expose separate explicit fields for account approval, property approval, public listing state, and operational access; add audit events and a reconciliation report for existing contradictions. Public booking must require the intended publishable property state and account policy without changing historical bookings.

**Security/financial implications.** This is an authorization and operational-integrity blocker. A stale approved account could access partner operations; a pending property could be bookable; a correction-required property could remain visible; inventory, payout and settlement ownership could become inconsistent.

**Regression risks.** Locking legitimate partners, unpublishing existing approved inventory, changing customer availability, or changing settlement attribution. Migration must be dry-run first and historical bookings must remain immutable.

**Required automated tests.** A full state matrix for hotel and cab partners; admin transitions; correction/rejection/resubmission; account switching; route authorization; public listing visibility; booking creation rejection; concurrent approval updates; idempotent reconciliation; audit event creation.

**Required manual tests.** Authorized partner/admin/customer accounts across every matrix state on website and Android; refresh/restart; direct URL access; old booking visibility; public availability; logout and role switch.

**Dependencies.** Project-owner approval of canonical policy; a sanitized staging database snapshot; admin test accounts; migration/reconciliation tooling; QA-008 dependency.

**Release impact.** **P0 release blocker.** Do not release until the state matrix is implemented, reconciled, and tested.

### VRS-QA-011 — Razorpay checkout price mismatch

**Original reported behavior.** After a partner changed a room price, customer/Razorpay could show the old price, creating a potential incorrect charge, booking, or financial record.

**Current reproducibility.** The exact live mismatch was not reproduced because no authorized live payment was performed. Source tracing confirms an important distinction: the customer page calculates and displays a client-side summary, while the backend creates a server-authoritative quote and Razorpay order. This protects the provider amount but does not guarantee the displayed pre-checkout summary matches the server amount. QA-011 remains release-blocking.

**Data flow and evidence.**

1. `RoomTypeDetail.tsx` calculates nights, room quantity, taxes, convenience fee, total, and payable-now from the loaded room type and sends a client `totalAmount` in the booking request.
2. `POST /api/bookings/room-type` does not trust the client total; it uses the server rate engine/`createBookingQuote()` and stores server-derived money fields and `paymentHoldExpiresAt`.
3. `POST /api/payments/razorpay/orders` loads the authorized booking and calls `payableAmountForBooking()`; it reuses an existing order only when amount/currency/state match, otherwise it creates a new server-priced order.
4. `POST /api/payments/razorpay/verify` checks booking/order identity, signature, provider amount/currency, capture state, inventory locks, and hold expiry before marking paid; mismatch is rejected/reconciled.
5. The frontend opens Razorpay using the returned order amount, so an actual provider overcharge from a stale client total is guarded against by the backend. The visible summary can still be stale or differ from the server quote before checkout.

**Expected / actual.** Expected: customer summary, persisted booking quote, Razorpay order, payment verification, receipt, admin and partner records all show the same server-authoritative amount, with a reprice prompt if rates changed. Actual: server-side protections are present, but no explicit client reconciliation step or authorized end-to-end evidence proves all surfaces agree after a rate change.

**Affected frontend files.** `frontend/src/pages/RoomTypeDetail.tsx`; booking store and `BookingDetail.tsx`; receipt/booking/admin/partner amount displays.

**Affected backend files.** `backend/routes/booking.routes.js`; `backend/routes/payment.routes.js`; `backend/utils/bookingPayable.js`; server rate/quote utilities; payment reconciliation/webhook utilities.

**Affected endpoints.** Room-type booking creation; Razorpay order creation; payment verification; webhook/reconciliation; booking detail/receipt/admin/partner booking reads.

**Database impact.** Booking quote/money fields, payment order identifiers/status, payment verification and reconciliation records, inventory locks, receipts/ledgers. Existing records must not be silently rewritten.

**Proposed correction.** Return a canonical quote/version from booking creation and expose it to the summary; refresh/revalidate the quote immediately before payment; display the exact server order amount and line items; reject or clearly prompt on rate-version changes; retain all existing server amount/signature/capture checks; audit every mismatch.

**Security/financial implications.** Never trust client totals. Prevent undercharge, overcharge, stale inventory, duplicate orders, and mismatched receipts. Razorpay provider amount must remain equal to the server payable amount in paise and INR.

**Regression risks.** Legitimate price changes can interrupt checkout; tax/commission/advance rules can diverge between display and server; rounding differences can appear in receipts.

**Required automated tests.** Rate change between page load and booking; rate change between booking and order; tax/fee/rounding; multiple rooms/nights; advance/full payment; order reuse; expired hold; verify mismatch; webhook duplicate; receipt/admin/partner equality; idempotent booking.

**Required manual tests.** Authorized staging rate update while a customer page is open; compare UI quote, database booking, Razorpay test order, verification response, receipt, admin and partner panels. No real money.

**Dependencies.** Razorpay test credentials, staging rate-update capability, immutable quote/version design, finance owner sign-off.

**Release impact.** **P0 release blocker** until server/UI/provider/record equality is evidenced.

### VRS-QA-012 — Unpaid booking expiration

**Original reported behavior.** An abandoned Razorpay checkout remained visible in Admin/Partner and could confuse staff or interfere with availability. The stated rule is an unpaid reservation hold of at most 30 minutes, with expiry, inventory release, late-payment reconciliation, and valid Pay Later behavior.

**Current reproducibility.** The lifecycle code and tests cover expiration behavior, but the current local environment sets `BOOKING_EXPIRATION_ENABLED=false`, and no production worker/Redis schedule evidence was available. The issue therefore remains open.

**Expected / actual.** Expected: pending unpaid booking expires no later than the approved hold, releases inventory, disappears from actionable partner operations, is auditable in admin, and a late provider payment is reconciled rather than silently applied. Actual: API/payment paths check hold expiry, but the background sweep depends on a separate worker and enabled scheduler; an abandoned record can remain until that path runs. The exact production delay and panel filtering are unverified.

**Evidence-supported root cause or suspicion.** `getBookingExpirationEnabled()` uses env or production default true; local env explicitly disables it. `backend/worker.js` schedules the expiration sweep only when enabled and requires Redis. `sweepBookingExpiration()` finds stale pending/awaiting-payment records; `processBookingExpirationJob()` checks Razorpay provider state before expiring; `expirePendingBookings()` performs an atomic state transition and releases inventory. Partner actionable booking filters exclude several pending/expired states, but admin visibility/reconciliation behavior needs proof. Thus the likely failure is worker/config/observability or delayed panel filtering, not absence of lifecycle code.

**Affected frontend files.** `BookingDetail.tsx`; customer booking history/detail; partner bookings; admin booking/reconciliation views; countdown/expired-state components.

**Affected backend files.** `backend/utils/bookingExpirationJobs.js`; `backend/worker.js`; `backend/utils/reservationLifecycle.js`; payment order/verify routes; partner/admin booking routes; payment reconciliation utilities.

**Affected endpoints/jobs.** Booking create; Razorpay order/verify; webhook; booking-expire-pending sweep and worker; admin/partner booking reads; reconciliation endpoints.

**Database impact.** Booking status/payment status/verification/payout fields, `paymentHoldExpiresAt`, `expiredAt`, inventory locks, reconciliation records and audit events. Expiry must be atomic and idempotent.

**Proposed correction.** Confirm the hold policy (30 minutes for the affected property types, while preserving distinct Dharamshala rules); enable and monitor the production worker; add a bounded sweep that is safe across restarts; filter operational panels by lifecycle state while retaining admin audit/reconciliation visibility; reconcile late successful/unknown payments; test Pay Later separately.

**Security/financial implications.** Stale holds can deny inventory to other customers; expiring a booking with a captured/unknown payment can create financial loss or double fulfillment. Provider-state checks and reconciliation must remain mandatory.

**Regression risks.** Premature expiry due to clock skew, legitimate Pay Later cancellation, duplicate worker execution, race with payment verification, and customer confusion if an expired booking remains cached.

**Required automated tests.** 30-minute boundary, clock skew tolerance, worker restart, duplicate sweep, payment absent/failed/captured/unknown, late webhook, inventory release, panel filters, Pay Later, reconciliation idempotence, concurrent verify/expire.

**Required manual tests.** Staging booking with accelerated clock/test hook; abandon checkout; inspect customer, partner, admin, inventory and reconciliation; restart worker; simulate late provider event. No production payment.

**Dependencies.** Production Redis/worker access, approved hold policy, provider test access, observability and staging data.

**Release impact.** **P0 release blocker** until worker execution and boundary behavior are proven.

### VRS-QA-013 — Booking data loss after refresh

**Original reported behavior.** Refreshing during booking lost entered information/progress. Incomplete or duplicate bookings could still be created or displayed.

**Current reproducibility.** Source tracing confirms partial persistence but not full draft recovery. `RoomTypeDetail.tsx` stores only selected dates, origin, guest counts, room quantity, payment option and terms in `sessionStorage` for 30 minutes. It does not persist customer contact fields, server booking ID, order ID, current step, or a durable resume token. `bookingStore.ts` keeps `myBookings` in memory and creates an idempotency key for the current component session. No authorized refresh matrix was executed, so the issue remains open.

**Expected / actual.** Expected: refresh or app resume preserves safe form progress, revalidates rates/availability, resumes an existing pending booking rather than creating a duplicate, and clearly distinguishes a draft from a server booking. Actual: some form fields may restore in the same browser session, but a refresh after booking creation or an app restart can lose the current step and server identifiers; resubmission can create a new booking when the original idempotency key was not retained or the flow is guest-based.

**Data flow and evidence.**

1. The detail page stores a room-type/session draft in browser `sessionStorage`.
2. Booking creation posts to `/api/bookings/room-type`; server quote and hold are created.
3. The client keeps the booking/order reference in page state/navigation, not a durable resume record.
4. Payment order creation is server-authoritative and can reuse an existing valid order, but only if the user returns with the booking identity.
5. Authenticated `myBookings` is refetched from the server after page load; guest access depends on its access token/link and is not a general draft recovery system.

**Affected frontend files.** `frontend/src/pages/RoomTypeDetail.tsx`; `frontend/src/pages/user/BookingDetail.tsx`; `frontend/src/store/bookingStore.ts`; booking forms, route state and Android resume handling.

**Affected backend files/endpoints.** `backend/routes/booking.routes.js`; booking model/idempotency logic; payment routes; reservation lifecycle and access-token helpers.

**Database impact.** Booking creation, idempotency keys, inventory locks, guest access tokens, payment holds and order references. A durable draft may require a new model/fields or a carefully scoped reuse of pending booking records; personal data retention must be approved.

**Proposed correction.** Define draft versus created-booking states. Persist a minimal, user-scoped draft with expiry (or a durable pending-booking resume token), restore it on refresh/restart, revalidate availability/rate/terms, and make submit idempotent across retries, tabs, Android resume and guest flows. Never store payment secrets or unnecessary personal data in local storage. Clear or expire drafts predictably after completion/cancellation.

**Security/financial implications.** Duplicate bookings can double-hold inventory or charge a customer; an exposed guest resume token can reveal PII; stale drafts can use old rates. Server must remain authoritative for quote, permissions, payment and expiry.

**Regression risks.** Restoring another user’s draft after account switching, retaining PII too long, creating a stale booking instead of a draft, and breaking legitimate back navigation.

**Required automated tests.** Refresh at every step; refresh before/after booking creation; browser restart; Android process death/resume; duplicate submit; two tabs; guest and authenticated users; account switch; stale draft; rate/availability revalidation; idempotency conflict; payment order reuse; expiry cleanup.

**Required manual tests.** Website hard refresh, Android background/kill/resume, slow network, browser back, payment cancel, retry, logout/login as another user, and customer/partner/admin record counts.

**Dependencies.** Product decision on draft retention/PII and guest recovery; idempotency contract; QA-011 and QA-012 lifecycle decisions; staging data.

**Release impact.** **P0 release blocker** because duplicate bookings and financial/inventory side effects are possible.

### VRS-QA-014 — Notification and alarm functionality

**Original reported behavior.** Android notification/alarm behavior was unreliable; partners needed device push and audible alerts for operational events.

**Current reproducibility.** No physical Android or provider-delivery run was available. Source and backend foundation tests show a substantial implementation: device registration, polling, in-app notifications, Android notification channel, FCM/Web Push paths, alarm handling, recovery jobs and invalid-token revocation. Delivery in foreground/background/terminated states is not proven.

**Expected / actual.** Expected: authorized partner/admin receives a durable alert, system notification and appropriate sound/vibration/deep link for relevant events; acknowledgment is durable and duplicate delivery is controlled. Actual: in-app/polling and source-level paths exist, but permission, FCM credentials, Android channel behavior, OEM battery restrictions, background delivery, sound policy and deep links remain unverified.

**Evidence-supported root cause or suspicion.** `BookingAlarmManager.tsx` requests/uses permissions, creates an Android channel, registers listeners/devices and falls back to in-app history/alarm. Backend notification routes and `notificationDelivery.js` provide durable delivery/recovery. The likely open risk is environment/device/provider configuration and lifecycle behavior rather than a missing UI screen. No physical evidence proves the native plugin callback or locked-device behavior.

**Affected frontend files.** `frontend/src/components/notifications/BookingAlarmManager.tsx`; partner/admin notification screens; service worker and native Capacitor push integration; deep-link routing.

**Affected backend files/endpoints.** `backend/routes/notification.routes.js`; `backend/utils/notificationDelivery.js`; queue factory/worker; event producers for bookings and partner review.

**Affected endpoints/jobs.** `/api/notifications`; `/api/notifications/devices`; `/api/notifications/push-config`; test push/acknowledge/retry routes; notification delivery and recovery jobs.

**Database impact.** Device registrations, notification deliveries, acknowledgment/alarm state, retry/reconciliation metadata. These records must remain user-scoped and idempotent.

**Proposed correction.** Verify provider credentials and delivery telemetry in staging; test native permission/channel/deep-link behavior; define critical-event retry/escalation and duplicate policy; preserve in-app history when push fails; report device/token state to staff without exposing tokens.

**Security/financial implications.** Notifications must not leak booking/customer data to the wrong device; delivery is operationally important but not authorization. A push must never be treated as proof of payment or approval.

**Regression risks.** Repeated alarms, autoplay restrictions, battery/OEM suppression, permission-denied loops, stale device tokens and duplicate recovery jobs.

**Required automated tests.** Device ownership, token revocation, deterministic delivery key, retry/backoff, acknowledgment, expiry, deep-link authorization, duplicate event, queue restart and in-app fallback.

**Required manual tests.** Android foreground/background/terminated, locked screen, permission grant/deny, sound/vibration/channel settings, app restart, two devices per partner, web browser, admin and partner booking events.

**Dependencies.** FCM/Web Push credentials and configuration, physical devices, OEM matrix, approved sound/urgency policy, running worker/Redis.

**Release impact.** P1 operational blocker; P0 for a launch policy that requires real-time partner acceptance/booking alerts.

## 5. Android build and route-audit blockers

### 5.1 Standard Capacitor synchronization

**Failing command:** `npm run cap:sync` from `F:\vrindavan-sarthi\frontend`, which runs `cap sync android` after the Android-mode build. The standard CLI failed before normal synchronization completed with:

`SystemError [ERR_SYSTEM_ERROR]: A system error occurred: uv_os_get_passwd returned ENOMEM (not enough memory)`

**Known environment:** Node `v24.11.1`; npm `11.6.2`; Capacitor packages/CLI `8.6.2`; Windows host. The error originates in Node/libuv user-information lookup (`os.userInfo()`/`uv_os_get_passwd`) rather than an application route or Android compile error. The exact host memory pressure and process contention at failure time were not captured, so a definitive OS-level cause cannot be claimed.

**Existing safe workflow:** `npm run cap:sync:safe` invokes `frontend/scripts/cap-sync-safe.cjs`, which catches the narrowly identified `uv_os_get_passwd` failure and supplies a safe user-information fallback before loading the Capacitor CLI. Phase 8 evidence says this workflow copied web assets, config and plugins successfully.

**Equivalence assessment:** Safe sync proves that the project can complete the copy/plugin steps through the workaround. It does not prove the standard CLI is healthy on the host, nor does it substitute for verifying every generated asset, native plugin registration, Android manifest/resource, Gradle output and runtime behavior after a normal sync. No source fix is authorized in Stage A.

**Required permanent investigation.** Reproduce on a clean host/process with captured memory/commit limits; compare supported Node versions; inspect the Capacitor CLI/libuv call site; verify standard sync on a clean checkout; retain the safe workflow only as a documented emergency workaround until equivalence is proven. After any sync, inspect `android/app/src/main/assets/public`, plugin registrations, manifest/resources, Gradle build, APK contents and physical runtime.

### 5.2 Strict lazy-route audit timeout

The strict run required every lazy route to reach a stable rendered state and reached the 600,000 ms browser/Vite HMR harness timeout. The fixture audit separately passed 278 presentation checks, and a clean temporary server passed the staff route case that had timed out on the long-lived 8081 session. This evidence points to a test-server/HMR/session/resource limitation as a credible cause, but it does not eliminate a lazy-route hang.

**Not established:** whether the timeout is caused by the harness, a stale long-lived dev server, HMR/resource exhaustion, a route-level lazy component, an API wait, or a browser process leak. It must not be reported as an application failure or a complete pass.

**Required rerun design:** production `dist` or a clean long-lived preview server; one fresh browser context per route/role; route-load timeout separate from assertion timeout; lazy chunk/network logs; API fixtures with explicit resolution; console/page-error/request-failure capture; bounded retries; screenshot and trace for the first stalled route; no inherited 8081 session state.

## 6. Physical Android testing priority

The existing checklist is retained at `audit-report/phase8-physical-android-test-checklist.md`. No physical results are fabricated. The recommended order is:

1. **Install and identity:** verify APK fingerprint, package, version, cold launch, status/navigation insets, and safe account setup.
2. **Customer core:** homepage, discovery, property/room detail, image gallery, dates/guests, booking summary, back navigation, resume/restart.
3. **Authentication/profile:** password login/logout/session restore; Google sign-in in a configured environment; photo picker/upload, restart, navbar/bottom-nav synchronization, account switch.
4. **Network resilience:** stable network, airplane/offline transition, retry/reconnect, broken image/map fallback, slow network.
5. **Booking/payment presentation:** rate/quote summary, validation, payment modal/cancel/retry/expiry presentation using test credentials only; do not make real payments.
6. **Partner operations:** hotel and cab accounts, onboarding states, inventory/rates, bookings, notifications, profile, keyboard forms, long labels.
7. **Administrator operations:** authorized dashboard/tables/finance/notifications; unauthorized customer/partner access; logout/session expiry/account switch. Do not document the confidential VRS-ENH-001 activation location.
8. **Device/accessibility matrix:** gesture navigation, three-button navigation, landscape, keyboard open, increased font/display size, TalkBack, reduced motion where supported, background/kill/resume.
9. **Evidence and sign-off:** record device/model/Android version/network, route, expected/actual, status, screenshot/recording name and defect ID. Mark unavailable scenarios `BLOCKED`, never `PASS`.

Suggested allocation remains Phone 1 customer discovery, Phone 2 property/room, Phone 3 auth/profile, Phone 4 network/error states, Phone 5 hotel partner, Phone 6 cab partner, Phone 7 accessibility/navigation modes, and Phone 8 administrator/staff.

## 7. Final Stage A finding

The codebase contains meaningful controls and test coverage, especially for server-derived payment amounts, payment verification, reservation lifecycle, OAuth transaction safety, notification durability, and responsive presentation. Those controls reduce risk but do not close the reported defects without the missing role-authorized, provider, worker, device, and end-to-end evidence.

Stage A therefore recommends:

- Keep QA-009, QA-011, QA-012, and QA-013 as P0 release blockers.
- Treat QA-003 as a P0 supported-authentication blocker until callback/configuration is corrected and verified.
- Keep QA-001, QA-002, QA-005, QA-014, standard Capacitor sync, and physical Android evidence as P1 blockers pending the appropriate proof.
- Keep QA-004, QA-007, and QA-008 open until provider/discoverability/state-matrix retests pass.
- Preserve QA-006 as resolved and QA-010 as implemented but awaiting broader retest, per Phase 8.
- Do not begin Functional Stabilization Stage B until the project owner explicitly authorizes implementation.

The confidential VRS-ENH-001 gateway was not modified, relocated, disclosed, or tested as part of this audit.
