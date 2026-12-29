# Vrindavan Sarthi — Production Deployment and Rollback Report

**Date:** 29 December 2026  
**Status:** **Prepared plan only — deployment not authorized or performed**

## Current state

No Render deployment, Vercel deployment, DNS change, MongoDB migration, Google Cloud change, Razorpay configuration change, notification-provider change or Google Play action was performed during Stage 4.

The current source is on branch `release/android-1.0.1-internal` at HEAD `aea5ba5`, with a non-clean worktree containing prior authorized implementation and audit changes. A clean release commit/tag has not been created because the release gates are not closed and the worktree contents have not been owner-approved for release selection.

## Required approvals before deployment

1. Database owner: sanitized production target identity, backup and restore proof, migration dry run and rollback approval.
2. Finance owner: Razorpay test matrix passed and live configuration independently approved.
3. Google Cloud owner: production OAuth callback/origin/branding and Android signing fingerprints verified.
4. Notification owner: synthetic FCM/Web Push delivery matrix passed.
5. QA/device owner: completed physical Android report with device metadata and evidence.
6. Release owner: clean source selection, version approval, upload-key availability and Play closed-testing approval.

## Production database protection plan

Before any migration:

- Identify the exact authorized Atlas cluster and database without printing credentials.
- Record backup identifier, timestamp, retention and restore test result.
- Inventory users, partners, properties, rooms, inventory, rates, bookings, payments, refunds, ledgers, settlements, payouts and notifications.
- Run schema/index checks against a restored copy or approved staging clone.
- Execute migration dry run and compatibility checks against existing records.
- Confirm idempotency and rollback procedure.
- Obtain written approval for the exact migration command and maintenance window.

No local test database may be substituted for production data, and no collection reset or destructive cleanup is authorized by this report.

## Deployment order after approval

1. Freeze and identify the approved source commit.
2. Verify production environment variables and remove all local URLs, test keys and disposable database settings from the release configuration.
3. Apply only the approved, reversible database migration.
4. Deploy the backend with readiness and error monitoring.
5. Verify backend health, authentication, booking availability, pricing and role guards.
6. Deploy the frontend and verify both production domains.
7. Run authorized non-financial smoke tests.
8. Record backend/frontend deployment identifiers and timestamps.
9. Upload the signed AAB only to the approved Closed Testing — Alpha track after Play Console review.

## Rollback procedure

If a critical defect occurs, stop rollout first. Do not delete records or overwrite the database.

- Frontend defect: restore the last known-good Vercel deployment.
- Backend defect: restore the last known-good Render deployment and preserve logs.
- Migration defect: execute the owner-approved reverse migration or restore the verified backup only after confirming the recovery window and data-loss implications.
- Payment or inventory inconsistency: stop affected operations, preserve provider/webhook records, reconcile before resuming, and do not issue unapproved refunds or edits.
- Android regression: do not assume server rollback fixes installed clients; prepare a higher unused version code and release only after verification.

## Deployment record template

The following fields remain intentionally blank until authorized work occurs:

| Field | Value |
|---|---|
| Approved source commit | Pending owner approval |
| Backend deployment ID | Not deployed |
| Frontend deployment ID | Not deployed |
| Database backup ID/time | Not performed |
| Migration ID/result | Not performed |
| Health verification | Not performed |
| Rollback reference | Prepared above; not exercised |
| Play release ID | Not uploaded |

