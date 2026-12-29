# Stage 1B Booking, Payment and Partner Operational Integrity Report

**Project:** Vrindavan Sarthi Enterprises  
**Scope:** VRS-QA-009, VRS-QA-011, VRS-QA-012 and VRS-QA-013 only  
**Verification date:** 29 December 2026  
**Environment:** Local repository; no production database, deployment, or real payment was used

## Executive summary

The four authorized Stage 1B corrections were implemented in the current working tree:

- Partner operational eligibility is now derived from approved account status plus an approved, active property. Property approval changes resynchronize the partner account status, and public room booking requires a live property and an approved, unsuspended partner.
- Room booking checkout now carries a server-generated quote identity and stores an immutable pricing snapshot on the booking. Razorpay order creation and payment verification use the booking snapshot rather than client-submitted monetary values. A quote identity mismatch requires customer review instead of silently repricing.
- Unpaid checkout attempts retain their server-controlled hold and can expire through the existing backend expiration worker. Inventory release is guarded so concurrent expiration/cancellation paths do not release or process waitlists twice. Late captured payments are routed to reconciliation rather than auto-confirmed.
- Room booking drafts persist only non-sensitive selection data plus an idempotency key, and logged-in booking creation restores the same booking attempt rather than creating a duplicate after refresh. Dismissed payment attempts retain provider history and remain retryable while the hold is active.

Automated code-level verification is green for the targeted scope: the final focused Stage 1B run passed **41/41 tests**, the frontend baseline passed **147/147 tests**, TypeScript passed, the website and Android-mode bundles built, and the native Android debug APK built.

Stage 1B is **not marked fully release-closed** because the authorized isolated MongoDB test target (`PHASE_2_1_MONGO_URI`) was not available and no authorized Razorpay test credentials/provider transaction were available. The full backend suite therefore reported environment-blocked integration failures. No production records were changed.

## Original root causes

### VRS-QA-009

- Partner status, property approval, property publication, and operational route access were not evaluated from one consistent eligibility rule.
- The onboarding checklist could label a property “Listing Live” from approval alone, even when the property was inactive or the partner account was not approved.
- Hotel decisions resynchronized partner status, but cab decisions and correction decisions did not consistently do so.
- Protected partner middleware allowed a non-approved partner status when the field was absent.

### VRS-QA-011

- The customer room detail page calculated display totals from `RoomType.pricePerNight`, while partner rate-plan updates were calculated by the backend quote/rate engine.
- The booking and payment flow did not carry a durable quote identity or immutable price snapshot through checkout.
- This allowed the customer summary, booking amount, Razorpay order amount, and verification amount to drift when a rate changed during review.

### VRS-QA-012

- The project already had server-side hold expiry infrastructure, but checkout failure/dismissal and inventory release paths were not sufficiently coordinated for retry and concurrent callback behavior.
- Inventory release could be repeated by competing callers, causing duplicate waitlist processing and stale-document saves.
- A delayed provider event for an old payment order could be applied to the current booking attempt without distinguishing historical orders.

### VRS-QA-013

- The room detail draft persisted only part of the selection and did not durably preserve the booking-attempt idempotency key or account owner binding.
- Refresh/re-entry could therefore lose the selection or create another booking attempt instead of restoring the existing one.

## Implemented corrections

### VRS-QA-009 — partner approval and live operations

- Added a shared partner status synchronizer that considers approved active/published hotels and approved available/active cabs.
- Admin hotel approval, correction, and cab approval decisions now call the synchronizer.
- Partner property submission remains available through its explicit role check, while protected operational partner routes require exactly `partnerStatus === 'approved'`.
- `Listing Live` is now shown only when the approved property is active/published and the account is approved.
- Public room-type booking and public rate quotes require an approved active property and an approved, non-suspended partner account.
- Added the `correction_required` partner status normalization to the frontend auth store.
- No onboarding completion path automatically approves a partner.

### VRS-QA-011 — Razorpay pricing integrity

- Added `Booking.pricingSnapshot` with quote identity, quote time/expiry, rate-plan identity, nightly breakdown, taxes, fees, total, payable amount, balance, and payment option.
- Added `Booking.paymentOrderHistory` to retain superseded/dismissed provider order references without making them the active order.
- The customer room page requests `/api/rates/quote` immediately before creating a booking, compares the server total with the displayed total, and sends the quote identity with the booking request.
- Booking creation rejects a changed quote identity with `QUOTE_CHANGED_REVIEW_REQUIRED`.
- Payment order creation, Razorpay verification, and payment reconciliation derive the payable amount from the stored snapshot first.
- Default rate-plan writes synchronize the legacy `RoomType.pricePerNight` display field. Date-specific calendar overrides remain server-authoritative through the quote endpoint.
- Existing signature verification, INR/paise checks, provider capture checks, duplicate callback protection, and reconciliation paths remain in place.

### VRS-QA-012 — unpaid booking expiry

- Existing `paymentHoldExpiresAt` remains the authoritative hold timestamp, defaulting to the existing 30-minute policy for immediate-payment bookings.
- Dismissed/failed frontend attempts reset the active Razorpay attempt to retryable pending state, record the prior provider order/payment reference, and do not extend the hold.
- Expired holds continue to transition to `expired`, mark payment expired, and release physical room locks.
- Inventory release now uses an atomic persisted marker for real Mongoose documents and an in-memory marker for test/plain fixtures. Waitlist processing is performed only by the winning release caller.
- A captured payment for a released/expired booking or a historical replaced order is sent to payment reconciliation and is never auto-confirmed.
- A delayed `payment.failed` event for a dismissed historical order is ignored for booking termination, so it cannot close a still-valid retry window.

### VRS-QA-013 — refresh-safe booking recovery

- The room detail draft stores the property/room context, dates, occupancy, room quantity, payment option, terms acknowledgement, owner key, and idempotency key. It does not store payment card data, Razorpay secrets, passwords, OTPs, or access tokens.
- Drafts expire locally after 30 minutes and are cleared after completion or owner mismatch.
- Authenticated booking creation uses the same idempotency key to return the existing booking attempt rather than creating a duplicate.
- Guest access remains governed by the existing guest access token flow; no new credential is placed in browser storage.
- Payment dismissal/failure returns the customer to a retryable state while the server hold is active.

## Changed-file inventory

Stage 1B implementation and targeted verification touched these files. The repository already contained unrelated UI, authentication, Android, and audit changes; those were preserved and not reset.

- `backend/middleware/auth.js`
- `backend/models/Booking.js`
- `backend/routes/booking.routes.js`
- `backend/routes/partner.routes.js`
- `backend/routes/payment.routes.js`
- `backend/routes/rate.routes.js`
- `backend/utils/bookingPayable.js`
- `backend/utils/partnerApproval.js`
- `backend/utils/partnerOnboarding.js`
- `backend/utils/rateEngine.js`
- `backend/utils/razorpayWebhook.js`
- `backend/utils/reservationLifecycle.js`
- `backend/tests/stage1b-booking-integrity.test.js`
- `frontend/src/components/partner/PartnerSetupChecklist.tsx`
- `frontend/src/pages/RoomTypeDetail.tsx`
- `frontend/src/store/authStore.ts`
- `audit-report/62-stage1-booking-payment-partner-integrity-report.md`
- `audit-report/63-stage1-functional-regression-matrix.csv`

## API and database changes

### API contract changes

- `POST /api/rates/quote` now fails closed for a non-live property or a partner whose approval is not current.
- `POST /api/bookings/room-type` accepts an optional `quoteId`; when present, it must match the freshly calculated server quote. The endpoint still calculates all money fields server-side.
- `POST /api/payments/razorpay/orders` uses `pricingSnapshot.payableAmount`, rejects reconciliation-required bookings, and rejects expired holds before creating/reusing an order.
- `POST /api/payments/razorpay/fail` records the attempt and leaves an eligible unpaid booking retryable instead of turning a checkout dismissal into an expired/paid state.

### Schema changes

- `Booking.pricingSnapshot` is additive and contains the customer-authorized price snapshot.
- `Booking.paymentOrderHistory` is additive and retains replaced/dismissed provider references.
- `Booking.paymentStatus` now accepts `reconciliation_required`, matching the existing reconciliation workflow.

No destructive migration was created or run. Existing documents remain readable through the legacy amount fallbacks when no snapshot exists.

## Booking-state and payment behavior

Normal immediate-payment flow:

`pending` -> active payment hold -> `confirmed` after server verification and valid inventory locks.

Dismissed/failed checkout before hold expiry:

`pending` -> pending retryable booking with the prior provider order recorded in history. The hold timestamp is unchanged.

Hold expiry:

`pending`/`awaiting_customer_payment` + unpaid + expired hold -> `expired`; payment is marked expired and inventory is released once.

Late captured provider payment:

No automatic confirmation. The booking/payment is marked for reconciliation and queued for controlled resolution.

Already paid, cancelled, expired, or reconciliation-required bookings cannot create a new automatic payment order.

## Security considerations

- Backend authorization remains authoritative; the quote identity and browser draft never grant a role or permission.
- Partner operational access still requires the approved role state and existing ownership checks.
- Browser storage contains only non-sensitive booking selection data and a random idempotency key; no authentication or payment secret is persisted there.
- Razorpay secrets remain backend-only.
- Payment signatures, amount/currency, capture status, order association, inventory locks, and duplicate callbacks remain server-verified.
- Historical provider events cannot silently overwrite the current payment attempt.
- The confidential administrator long-press gateway was not modified or disclosed.

## Automated test results

| Check | Result |
|---|---:|
| New Stage 1B regression tests | 3/3 passed |
| Final focused backend Stage 1B run | 41/41 passed |
| Existing backend baseline (`npm test`) | 38/38 passed |
| Frontend Vitest baseline | 147/147 passed |
| TypeScript (`npx tsc --noEmit`) | Passed |
| Frontend ESLint | 0 errors; 16 existing hook warnings |
| Website production build | Passed |
| Android-mode frontend build | Passed |
| Native Android debug APK (`assembleDebug`) | Passed |
| Full backend suite (`test:all`) | 356 passed; integration portion blocked by missing isolated Mongo target |

The full backend suite was not treated as a clean release pass. Its integration suites requiring `PHASE_2_1_MONGO_URI` attempted the configured local isolated endpoint and could not connect to `127.0.0.1:27018`. The run was not redirected to the production Atlas URI.

## Manual test results

Completed locally:

- Reviewed the customer room booking flow and checkout callback paths in the current source.
- Confirmed website and Android-mode bundles compile from the same updated functional code.
- Confirmed the native debug APK packages successfully.

Not completed and intentionally left open:

- No authorized Razorpay sandbox transaction was initiated.
- No physical Android device/WebView refresh-resume test was run.
- No isolated MongoDB integration scenario was run because the safe staging URI was unavailable.
- No production or deployed staging data was changed.

## Rollback procedures

Because the working tree contains substantial pre-existing user changes, do not use a broad reset or checkout operation. Roll back only the Stage 1B patch hunks/files after taking a diff backup:

1. Preserve `git diff` and the two Stage 1B reports.
2. Revert only the listed Stage 1B implementation files/hunks, leaving unrelated UI and auth changes intact.
3. Retain the additive Booking fields during a rolling rollback if old code may read the same documents; old code ignores the new fields.
4. If a deployment has already written snapshots, keep those fields until all readers are rolled back and verified.
5. Re-run the focused backend tests, frontend tests, TypeScript, and both builds after rollback.

No database migration or production rollback was executed.

## Remaining limitations and release status

- VRS-QA-009 is corrected in code and covered by automated authorization/onboarding checks, but live database approval-change scenarios remain unverified until the isolated Mongo target is available.
- VRS-QA-011 is corrected in code, but the final acceptance requirement for an actual authorized Razorpay test order remains open.
- VRS-QA-012 has passing unit/lifecycle coverage, but real concurrent expiration/payment/inventory integration remains blocked by the missing isolated Mongo target.
- VRS-QA-013 has passing build and contract coverage, but physical WebView/application restart and multi-user recovery tests remain open.
- The release blocker register was not marked closed because the required live payment and isolated integration evidence is not available.
- No Stage 2 work was started.

## Production deployment prerequisites

Before release approval:

1. Provide a disposable isolated MongoDB target through `PHASE_2_1_MONGO_URI` and rerun all blocked integration suites.
2. Provide authorized Razorpay test credentials/webhook delivery and verify order amount, signature, capture, retry, duplicate callback, and late-capture reconciliation end to end.
3. Run the Android WebView refresh/background/resume/restart matrix on a physical or approved emulator device.
4. Review the additive schema fields and indexes in staging without applying any production migration.
5. Re-run the regression matrix and update the release blocker register only from those results.
6. Obtain separate deployment/version/signing/Play Console authorization before any production release action.
