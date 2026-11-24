# Account deletion staging verification plan

Status: **BLOCKED — no disposable database or staging storage has been independently verified.** Updated 23 November 2026.

## Local verification completed

These are local unit, source, and filesystem checks, not database-backed staging evidence:

- Focused account-deletion processor, workflow, and staging-guard tests: **29 passed, 0 failed**.
- Standard backend `npm test`: **37 passed, 0 failed**. Its three configured test files were inspected and do not open a MongoDB connection.
- Frontend Vitest: **125 passed, 0 failed** across 14 files.
- Frontend TypeScript check: **passed**.
- Website production build: **passed**.
- Android-mode frontend build: **passed**.
- Backend syntax checks for account-deletion modules/tests and `git diff --check`: **passed**.
- Website and Android-mode builds emitted two CSS parser warnings about unexpected `{` characters; neither build failed.
- An isolated temporary-directory adapter test created and deleted a synthetic local file. No Cloudinary request was made.

No account-deletion database integration suite currently exists in `backend/tests`; the 20 scenarios below therefore remain **BLOCKED / NOT RUN**, not passed. `test:all` was not run: it includes database-backed integration tests, and no disposable MongoDB was available. Docker and local `mongod` are unavailable in this Windows environment, so no container or Windows service was installed or started.

This document describes the synthetic-only verification boundary. It does not authorize use of production, the existing nonempty Atlas test database, or any unverified service.

## Current safety state

- The destructive staging target allowlist in `tests/helpers/accountDeletionStagingTarget.js` is intentionally empty.
- The known nonempty Atlas target `cluster0.jtpto1v.mongodb.net` / `VrindavanSarthi` is explicitly protected and cannot be used by this suite.
- No staging database, Cloudinary staging account, or local staging upload directory is currently configured in the active process environment. Secret values and `.env` contents were not read. `docker` and `mongod` are unavailable on PATH; no MongoDB Windows service/listener was found during the environment check.
- No database or storage provider was contacted and no deletion integration test was run.
- The existing Mongoose staging helper is not reused because it approves the nonempty Atlas test database above.

## Data relationships inspected

The processor inventory in `utils/accountDeletionProcessor.js` covers these Mongoose models and references:

| Policy area | Models / references examined by deletion assessment and processor | Current expected handling |
| --- | --- | --- |
| Account and identity | `User`, `EmailOtp`, `OAuthTransaction`, bearer-token user lookup | Remove credentials and direct profile fields, set `deletedAt`, retain only a pseudonymous tombstone; OTP/OAuth transaction rows are deleted. |
| Booking and guest data | `Booking` via `userId`, `partnerId`, actor/history references; `BookingModification`; `RoomUnitBookingDay`; `RoomUnitBlock` | Active stays and unresolved work block completion. If approved, guest/contact/free-text details are scrubbed; booking/inventory facts are retained. |
| Payments and financial history | `Order`; `RefundOperation`; `PaymentReconciliation`; `WebhookEvent`; `FinancialLedgerEntry` | Pending payment/refund/reconciliation/settlement work blocks completion. Payment/ledger facts are not deleted automatically. Exact owned order contact fields can be scrubbed after approval. |
| Property ownership and inventory | `Hotel`, `RoomType`, `RoomUnit`, `RatePlan`, `RateCalendar`, `Cab`, `CabFare`, `Tour` | The processor does not delete properties. Any remaining ownership blocks completion. Transfer must be completed through an independently verified owner process first. |
| Channel / external reservations | `ChannelConnection`, `ChannelMapping`, `ChannelSyncOperation`, `ChannelInboundEvent`, `ChannelReconciliation`, `ExternalReservation` | Counts and references are assessed; deletion/transfer requires an owner-approved handling decision. |
| KYC and uploads | `User.partnerDocuments`; local upload references; Cloudinary public/private asset references | Only supported local/private references can be deleted. Unknown or ambiguous references fail closed. Cloudinary provider deletion is not verified by this plan. |
| Notifications | `NotificationDevice`, `NotificationDelivery`, `PartnerNotification` | Device credentials and direct delivery/notification records are removed when approved; authored content in shared notifications is redacted and unrelated recipients are preserved. |
| Support and public content | `SupportTicket`, `Review` | Open support cases block deletion. Approved handling removes direct requester and authored free-text identifiers while retaining allowed case/review facts. |
| Audit and request history | `AuditLog`, `AccountDeletionRequest` | Audit/request records require approved handling. The completed deletion request has its direct `userId` unset; the status token is stored hashed. |
| External processors/backups | Razorpay, Cloudinary, mail/push providers, Google sign-in, database/provider backups | No provider deletion API or approved retention schedule is inferred here. Owner/legal decision and provider evidence are required. |

Model names above are source-level Mongoose model names. Physical collection names must be confirmed against the approved disposable database before an integration run; this plan does not connect to discover them.

## Environment contract

The dedicated staging guard consumes only these names:

- `ACCOUNT_DELETION_STAGING_MODE`
- `ACCOUNT_DELETION_STAGING_MONGO_URI`
- `ACCOUNT_DELETION_STAGING_SYNTHETIC_ONLY`
- `ACCOUNT_DELETION_STAGING_STORAGE_MODE`

Required values are set privately by the operator; do not place them in tracked files or send them in chat. The URI must use MongoDB SRV with explicit TLS, a dedicated disposable database user, and an exact hostname/database pair independently reviewed and source-approved in `APPROVED_STAGING_TARGETS`. `MONGO_URI`, `MONGODB_URI`, and `PHASE_2_1_MONGO_URI` are rejected rather than used as fallback.

`ACCOUNT_DELETION_STAGING_STORAGE_MODE=isolated-temp` selects a fresh run-specific directory under the operating system temporary directory for synthetic local KYC files. Tests must inject the path into the document deleter. This does not verify Cloudinary deletion; Cloudinary tests require a separate staging cloud and a separately reviewed provider allowlist before they can be added.

At present the source allowlist is empty. Do not add a target until the owner provisions a disposable database, confirms its account/cluster separation and backup, and reviews the exact host/database pair. The known existing nonempty test database remains prohibited even if staging flags are set. The guard has a separate local-Docker mode for a generated `account_deletion_test_<run-id>` database on the exact private Compose service name `mongo`; this does not approve any Atlas host and requires the run-specific identifier and replica-set URI checks.

## Prepared Windows local preflight

`tests/staging/account-deletion-docker-compose.yml` and `tests/staging/run-account-deletion-docker.ps1` provision a one-run MongoDB replica set on an internal Docker network with no published port. The wrapper generates random per-run root/application credentials in memory, creates a per-run database/user, checks the app user has only `readWrite` on that database, verifies the source model indexes and duplicate Google subjects, then tears down only its uniquely named Compose project and volume. The Docker build context excludes `.env*`, uploads, host `node_modules`, and Git data. The preflight does not seed or delete application records and is not the 20-scenario deletion suite.

After the operator installs and starts Docker Desktop, the exact command is:

```powershell
Set-Location F:\vrindavan-sarthi\backend
.\tests\staging\run-account-deletion-docker.ps1
```

The script refuses to run if generic or existing Atlas database variables are present in that PowerShell session. It uses the `mongo:8.0` and `node:22-bookworm-slim` image tags; pin image digests before relying on it for long-term reproducibility. This configuration was only statically reviewed in this environment; Docker is unavailable, so it has not been built or executed.

## Synthetic scenario matrix and expected outcomes

All cases must run only after the database and storage preflight succeeds. Each fixture must use a unique run identifier, synthetic email/phone/name values, exact IDs captured from newly created documents, and retry-safe cleanup limited to those exact IDs. No prefix cleanup or collection/database drop is permitted. This repository currently has unit tests with in-memory model doubles and a local-file adapter test; it does not yet contain a real-MongoDB account-deletion scenario suite, so the matrix is a specification rather than executed automation.

| # | Scenario | Expected result |
| --- | --- | --- |
| 1 | Customer with no outstanding activity and all synthetic approvals | Account identity is pseudonymized; approved data actions complete; request has no direct user ID. |
| 2 | Partner after a verified ownership transfer | Deletion may proceed only after property records reference the transfer target and the assessment no longer finds owned assets. |
| 3 | Partner with unresolved property ownership | Blocked; property and partner remain unchanged. |
| 4 | Active booking | Blocked; booking and guest data remain unchanged. |
| 5 | Pending payment | Blocked; order/payment records remain unchanged. |
| 6 | Pending refund | Blocked; refund operation remains unchanged. |
| 7 | Pending settlement or reconciliation | Blocked; financial records remain unchanged. |
| 8 | Open support ticket | Blocked until resolved. |
| 9 | Missing retention/handling decisions | Blocked; no request is marked complete. |
| 10 | Approved handling decisions for synthetic categories | Only explicitly approved categories are deleted/anonymized/retained; no legal duration is inferred. |
| 11 | Identity/authentication cleanup | Credentials and direct identifiers are removed; tombstone rejects existing JWTs. |
| 12 | Guest/contact cleanup | Eligible guest fields are scrubbed while booking facts remain. |
| 13 | Local synthetic KYC asset | File inside the unique temp root is deleted; outside paths are untouched. |
| 14 | OTP, OAuth transaction, and device rows | Exact rows tied to the synthetic account are handled per policy. |
| 15 | Direct and shared notifications | Direct rows are removed; shared content is redacted without affecting other recipients. |
| 16 | Retry after completed processing | Second attempt is idempotent and reports already completed. |
| 17 | Injected storage failure | Request remains incomplete and retryable; no success status is returned. |
| 18 | Expired and valid status tokens | Expired token is denied; valid token can read only its own request. |
| 19 | Request ownership/pseudonymization | Request status is isolated to its token; completed request has no direct user ID. |
| 20 | Duplicate/concurrent processing | One operation completes at most once; duplicate/replayed attempt cannot re-delete or falsely complete. |

## Failure / recovery requirements

- Transaction rollback must be verified on a replica-set staging database; unsupported transaction mode is a blocker, not a silent skip.
- Storage deletion occurs before the MongoDB transaction, so a later transaction failure can leave the synthetic file already absent. The retry must treat that absence as success and must not mark the request complete until all database work succeeds.
- Inject storage failures only against the synthetic local adapter. Never use production Cloudinary credentials.
- Duplicate/concurrent attempts must preserve request-state compare-and-set semantics and the independent-review checks.
- Missing related rows must not trigger broad deletes or broaden filters.
- Audit log assertions must ensure no raw email, phone, KYC URL, token, payment payload, or secret is copied into a deletion event.

## Pass criteria

Every numbered scenario is reported `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN` with evidence. No scenario may be silently skipped. Database identity is checked before and after connection. Cleanup is exact-ID-only, and the run-specific storage root is removed only after all fixture cleanup has completed. Cloudinary behavior is reported separately unless verified against a separately approved staging cloud.

Any category with unknown legal retention or provider behavior remains blocked for owner/legal approval. The code must not invent a retention period or claim a legal obligation.

## Manual provisioning required before integration tests

1. Provision a new disposable database that contains no production or existing test records. Do not reuse `VrindavanSarthi` on `cluster0.jtpto1v.mongodb.net`.
2. Create a database user limited to `readWrite` on only that disposable database; enable TLS and narrowly allowlist the test runner IP.
3. Independently verify cluster/account ownership, database name, replica-set/transaction support, and a restorable backup.
4. Submit the exact hostname/database pair for source review. The source allowlist remains empty until that review.
5. Confirm whether local synthetic KYC storage is sufficient. If Cloudinary is required, provision a separate staging cloud and obtain independent cloud-name approval; never reuse production Cloudinary settings.
6. Privately set the required staging variables in a fresh test process. Do not use a `.env` file or inherit the generic URI variables.
7. Only after these checks, run the dedicated integration suite and verify its identity output before any fixture creation.
