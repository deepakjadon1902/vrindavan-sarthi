# VRS Production Release-Blocker Register

**Project:** Vrindavan Sarthi Enterprises  
**Stage:** Functional Stabilization — Stage A  
**Audit date:** 29 December 2026  
**Scope:** Release decision and evidence register; no implementation performed

## 1. Release decision

**Release status: BLOCKED.**

The UI/UX modernization handover is implementation-complete for its approved presentation scope, but the application is not production-release approved. The open functional issues below include authorization-state inconsistency, payment quote agreement, booking expiry, refresh/idempotence, OAuth availability, and notification delivery. The missing physical Android evidence, host-blocked standard Capacitor sync, and incomplete strict route audit are independent release gates.

This register does not represent an implementation or a production deployment. No application source, database, payment configuration, authentication/RBAC rule, version/signing setting, or deployment target was changed during Stage A.

## 2. Priority definitions

| Priority | Release meaning |
|---|---|
| **P0** | Must be closed with evidence before production approval. Includes security, authorization, payment, inventory, duplicate-booking, or supported-authentication failure. |
| **P1** | Must be closed or explicitly accepted by the project owner before release. Includes core availability, operational alerting, profile identity, offline recovery, native/build proof, and device evidence. |
| **P2** | Important quality or discoverability work; release may proceed only with owner acceptance and a documented follow-up if it does not affect a launch-critical flow. |

## 3. Functional blocker register

| ID | Priority | Status | Release blocker | Evidence and closure requirement |
|---|---:|---|---|---|
| VRS-QA-003 | P0 | **Open / suspected config** | Google sign-in can return `oauth_unavailable` or provider `redirect_uri_mismatch`. | Align exact web/Android callback configuration, pass OAuth unit and provider integration matrix, and complete authorized web + Android sign-in/cancel/retry/account-switch tests. |
| VRS-QA-009 | P0 | **Open / confirmed structural risk** | Account, hotel, cab, listing and partner route states can diverge. | Approve canonical policy; implement/test state matrix and reconciliation; prove protected routes and public listing/booking behavior for every state. |
| VRS-QA-011 | P0 | **Open / server guard exists** | Server order amount is protected, but UI quote, booking record, Razorpay order, receipt and staff panels are not proven equal after a rate change. | Authorized staging rate-change E2E test; assert paise equality, quote version, receipts, admin/partner views, mismatch rejection and no overcharge/undercharge. |
| VRS-QA-012 | P0 | **Open / worker proof missing** | Unpaid booking may remain until a separately configured worker sweep; late payment and inventory release need proof. | Run enabled production-like worker/Redis; prove 30-minute boundary, restart, provider states, inventory release, panel filtering and reconciliation. |
| VRS-QA-013 | P0 | **Open / partial draft only** | Refresh/resume can lose fields/current booking identity and can allow duplicate creation. | Define draft/resume policy; test refresh, restart, guest/authenticated retry, tabs, idempotence, expiry and account switch. |
| VRS-QA-001 | P1 | **Open / end-to-end unverified** | No central offline/reconnect state; map/image behavior is component-specific and raw network errors were reported. | Network-transition test on website and physical Android; clear stale/offline/retry/fallback behavior; prove mutations cannot duplicate or appear successful offline. |
| VRS-QA-002 | P1 | **Open / deployment dependent** | Render cold start can interrupt first auth/API request; local health/readiness does not prove deployed readiness. | Measure cold-start/readiness; define liveness/readiness; bounded retry; monitor the intended readiness signal and worker dependencies. |
| VRS-QA-005 | P1 | **Open / device persistence unverified** | Profile photo upload path exists but picker/storage/state/restart and all avatar surfaces are unproven. | Device picker/upload/restart/account-switch test; verify authenticated media storage, serialization, navbar/bottom-nav/profile sync and Google-photo precedence. |
| VRS-QA-014 | P1 | **Open / provider/device unverified** | Durable notification code exists, but native push, sound/vibration, background and terminated delivery are not proven. | FCM/Web Push staging delivery matrix; Android device/OEM matrix; permission, channel, deep link, retry, acknowledgement and duplicate tests. |
| Capacitor standard sync | P1 | **Host-blocked** | `npm run cap:sync` fails with Node/libuv `uv_os_get_passwd returned ENOMEM`. | Reproduce on clean host/process, establish supported runtime fix, prove standard sync and native/plugin output; retain safe workaround only as temporary evidence. |
| Physical Android evidence | P1 | **Blocked** | No physical phone, emulator or ADB was available. | Execute the eight-phone checklist and record PASS/FAIL/BLOCKED with device metadata, including accessibility, navigation modes, resume/restart and partner/admin flows. |
| Strict lazy-route audit | P1 | **Blocked / harness ambiguity** | Full lazy-render completion run hit the 600,000 ms browser/Vite HMR timeout. | Rerun on clean preview server with route-level timeout/trace/resource logs and prove all inventoried routes settle. |
| VRS-QA-004 | P2 | **Open / provider config** | Google provider page shows infrastructure hostname rather than approved identity. | Verify active OAuth client, consent branding, support identity and authorized domain in Google Cloud; complete provider screenshot review. |
| VRS-QA-007 | P2 | **Open / discoverability** | Partner CTAs exist in source but prominence and query-preserving flows are not live-verified. | Verify website/Android mobile menu, footer, registration and existing-partner login with anonymous test matrix. |
| VRS-QA-008 | P1 | **Open / state contract** | Compact onboarding states exist in source, but 13-step completion versus approval is not proven against live roles. | Define canonical onboarding enum and test incomplete/ready/submitted/pending/approved/correction/rejected states. |

## 4. Non-blocker and prior-scope reconciliation

| Item | Current status | Release treatment |
|---|---|---|
| VRS-QA-006 footer copyright | Resolved in Phase 8 evidence | Keep exact text; no further change required for this Stage A register. |
| VRS-QA-010 small operational action icons | Implemented, awaiting broader retest | Retest across staff routes and widths; do not call fully closed until evidence is attached. |
| VRS-ENH-001 secure long-press gateway | Preserved and not disclosed/modified | Outside this audit; no location or implementation change. |
| Eight-phase UI/UX modernization | Complete for approved presentation scope | Does not override functional release blockers. |

## 5. Financial and authorization gate

Production approval must not be granted until the following assertions are demonstrated in a sanitized, authorized staging environment:

1. A partner cannot use protected operations while account/property state is pending, rejected, correction-required, suspended, or otherwise unauthorized.
2. A property is publicly bookable only when the approved publishability policy is true; an account status discrepancy is visible and auditable.
3. A customer sees the same server quote represented in the booking record, Razorpay order, verification result, receipt, admin panel and partner panel.
4. A client-provided amount cannot alter the server payable amount.
5. An expired unpaid hold releases inventory atomically; a captured/unknown late payment enters reconciliation rather than silently expiring or fulfilling twice.
6. Refresh, retry, app restart, two tabs and duplicate clicks cannot create duplicate bookings or payment orders for one intent.
7. Historical bookings and financial records are immutable during any state reconciliation.

## 6. Evidence ledger

### Passed evidence

- Frontend automated suite: 147 tests passed.
- Focused backend stabilization/payment/dharamshala suite: 44 tests passed.
- Production startup/preflight and post-remediation checks: 22 tests passed.
- Payment reconciliation, notification foundation and queue foundation checks: 37 tests passed.
- Website build, Android-mode build, Android unit tests, lint and debug APK assembly passed.
- Fixture route/viewport audit: 278 checks passed.
- Fresh screenshot capture: 14 captures, zero unexpected page errors.
- Local `/api/health` and `/api/readiness` probes returned HTTP 200 in the available running environment.

### Not sufficient for release closure

- Unit/foundation tests do not prove deployed provider, database, worker, physical device or role-state behavior.
- The full OAuth V2 suite was not a clean integration pass in this workspace.
- No live/authorized Razorpay transaction was performed.
- No physical Android device/emulator/ADB evidence exists.
- Standard Capacitor sync is still host-blocked; safe sync is not equivalent proof.
- Strict lazy-route audit did not finish.
- Local backend uses `BOOKING_EXPIRATION_ENABLED=false`; production worker scheduling was not observed.
- Local OAuth configuration has an exact callback mismatch risk and no Android callback value; deployed configuration was not independently verified.
- A direct `npm run typecheck` command is unavailable in the current frontend package; the earlier Phase 8 TypeScript result came from a different command.

## 7. Required release evidence package

Before a release-candidate decision, attach:

- OAuth environment matrix and sanitized provider-console verification.
- Partner state-policy matrix, reconciliation dry-run output, and role/route test results.
- Price/quote/order/verification/receipt/admin/partner equality report using Razorpay test mode only.
- Expiration worker startup log, scheduler evidence, boundary test results, inventory release and reconciliation results.
- Booking refresh/resume/idempotence matrix for guest, authenticated, web and Android flows.
- Offline/network-transition evidence.
- Profile media persistence and navbar/bottom-nav synchronization evidence.
- Push/alarm delivery matrix with device/OEM/permission state and worker logs.
- Standard Capacitor sync output or an owner-approved documented runtime exception with equivalent native verification.
- Completed physical Android checklist and APK identity/fingerprint record.
- Clean strict lazy-route audit artifacts, including traces for any timeout.

## 8. Stop condition

This register is the Stage A stopping point. It authorizes no implementation, migration, payment, provider change, deployment, version/signing change, or Play Console action. Functional Stabilization Stage B requires explicit project-owner authorization.

## 9. Stage 3 evidence update — 29 December 2026

Stage 3 local verification added the following evidence without changing the production target:

- The corrected strict route audit passed all 84 inventoried routes with zero failed routes and zero page exceptions using isolated API responses and synthetic guest/customer/partner/admin sessions. This is route-rendering evidence, not provider or production-data evidence.
- The frontend suite passed 147/147 tests, TypeScript passed, lint passed with 0 errors and 16 pre-existing hook warnings, the website build passed, the Android-mode build passed, safe Capacitor synchronization passed, and the debug APK build passed.
- The isolated OAuth V2 suite passed 20/20 when run with approved localhost loopback access. The default sandbox run is not valid evidence because it cannot call its temporary loopback server.
- Actual MongoDB integration remained blocked before any connection because `PHASE_2_1_MONGO_URI` is not configured. The configured local `MONGO_URI` points to a non-isolated Atlas cluster and was not used for writes.
- Razorpay sandbox, notification-provider delivery and physical Android tests remained blocked because no approved isolated provider credentials/device/ADB environment was available.
- The standard `npm run cap:sync` still fails on this host with `uv_os_get_passwd returned ENOMEM`; `npm run cap:sync:safe` completed successfully and the resulting APK contains the Android build marker and current assets.
- The malformed empty-payload cases found by strict route testing were corrected in TourDetail, BookingConfirmation and PartnerSetupChecklist so incomplete API payloads resolve to safe empty/not-found states instead of uncaught render exceptions.

The release status remains **BLOCKED** until the material database, financial, provider, physical-device and standard-sync gates are closed with authorized evidence. No production deployment, data migration, version/signing change, Play upload or confidential administrator-gateway change was performed.
