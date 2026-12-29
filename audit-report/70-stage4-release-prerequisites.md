# Stage 4 Release Prerequisites

**Prepared:** 29 December 2026  
**Stage 3 decision:** **Not ready**  
**Purpose:** release-preparation checklist only; no deployment or Play action was performed.

## Remaining blockers before Stage 4 execution

1. Provide and independently verify an isolated MongoDB integration target named through `PHASE_2_1_MONGO_URI`; prove the database identity before any writes, run the 41 blocked database-backed scenarios, and clean only test-run-owned synthetic records.
2. Provide authorized Razorpay test-mode credentials and an isolated backend/database environment; run order, payment, signature, amount, webhook, retry, expiry and late-payment reconciliation scenarios. Never use live keys.
3. Provide authorized Google Cloud owner verification for branding, audience/testing, domains, web redirect URI and Android App Link configuration.
4. Provide Render owner access or a sanctioned test deployment to measure cold start, readiness, dependency recovery and no-mutation-replay behavior. Do not interrupt production.
5. Provide the FCM/Web Push test configuration and a controlled notification recipient; verify foreground/background/locked delivery, channels, permissions, sound, token rotation and deduplication.
6. Provide the eight allocated Android phones or approved emulator/ADB substitutes and complete report 69. Do not overwrite Play-installed builds without signing compatibility approval.
7. Resolve the standard Capacitor sync host failure (`uv_os_get_passwd ENOMEM`) or obtain an owner-approved reproducible runtime exception with equivalent native/plugin evidence.
8. Assess and remediate the backend dependency audit findings before release approval: installed dependency tree reports 2 critical and 5 moderate advisories, including Mongoose/MongoDB-driver and BullMQ-related ranges. Any upgrade requires compatibility tests and lockfile review.

## External configuration actions

### Google OAuth

The owner must verify these exact classes of values in Google Cloud, not copy local development values into production:

- Production backend provider callback: `https://<actual-backend-host>/api/auth/google/v2/callback`.
- Production frontend handoff: `https://<actual-frontend-host>/auth/google/callback`.
- Local development callback remains `http://localhost:5001/api/auth/google/v2/callback`; local handoff remains `http://localhost:8081/auth/google/callback`.
- JavaScript origins contain only origins, not callback paths.
- Branding, approved logo, support/developer email, authorized domains, privacy policy and terms are verified by the owner.

Google’s official guidance states that the redirect URI must match the registered URI and that JavaScript origins are origin-only; see [OAuth 2.0 for Web Server Applications](https://developers.google.com/identity/protocols/oauth2/web-server), [Google client setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid) and [OAuth policy requirements](https://developers.google.com/identity/protocols/oauth2/policies).

### Notification providers

- Configure Web Push VAPID values server-side only.
- Configure Firebase project/package/service-account values through the approved secret mechanism only.
- Confirm notification permission and channel behavior on a physical device.
- Never place private keys or service-account JSON in frontend assets, reports or source control.

## Production environment requirements

- Production `NODE_ENV=production`, HTTPS-only OAuth callbacks and approved CORS/origin allowlist.
- Verified MongoDB cluster/database identity, TLS certificate validation, backup/restore drill and least-privilege credentials.
- Worker/Redis configuration enabled and observed for expiration, reconciliation and notification jobs.
- `/api/health` used for liveness and `/api/readiness` used for dependency readiness.
- Payment webhook secret, Razorpay keys, email, media storage, FCM/Web Push and admin secrets stored outside source control.
- Render/UptimeRobot monitoring reviewed; monitoring must not be treated as a substitute for capacity/readiness reliability.
- No production write until synthetic staging evidence and owner approval are recorded.

## Database backup, migration and compatibility requirements

Before any Stage 4 migration or deployment:

1. Take and verify a restorable production backup with an owner-approved retention window.
2. Record the exact schema/index diff against the verified production database.
3. Test all indexes and new fields against representative legacy records in isolated staging.
4. Plan a forward migration and rollback/compatibility path; do not run migrations from this Stage 3 workspace.
5. Verify unique Google subject, booking reference, inventory date/room locks, notification device/event uniqueness and payment-order associations.
6. Confirm that rollback does not delete financial or audit history and that old clients remain compatible during rollout.

## Required deployment order

1. Owner approves the release candidate, database backup, migration plan, signing identity and external configuration matrix.
2. Deploy/verify backend configuration and database compatibility in the approved staging environment.
3. Run readiness, OAuth, booking, payment, expiration, notification and authorization smoke tests.
4. Apply only the approved reversible migration, if required, and verify indexes/records.
5. Deploy the website and confirm frontend/backend callback origins.
6. Build the release-signed Android artifact using the existing approved signing credentials; verify package, version, hash and asset marker.
7. Run the closed-testing rollout with staged testers, monitoring and rollback readiness.
8. Observe logs, readiness, payments, notifications and booking reconciliation before widening access.

## Rollback requirements

- Keep the previous website artifact and backend image/configuration available.
- Roll back application code before any irreversible data operation.
- Use backward-compatible migrations and a documented reverse/forward repair path; never restore a production backup over current data without owner approval.
- Disable only the affected worker/provider feature through an approved flag while preserving audit and financial records.
- Reconcile all payment/webhook/notification events after rollback.
- Record incident owner, time, affected bookings and customer/partner communication.

## Release signing and Google Play prerequisites

- Confirm the existing application ID `com.vrindavansarthi.app`, current version name `1.0.1` and version code `3`; Stage 3 did not change them.
- Verify the Play signing/upload-key ownership and backup process without exposing key material.
- Generate a release-signed AAB only after owner approval; Stage 3 generated only a local debug APK.
- Run Play pre-launch/device checks, privacy/data-safety declarations, content rating, screenshots, app links and closed-testing track notes.
- Confirm the production OAuth/FCM package and signing fingerprints match the release artifact.
- Do not upload to Google Play until every blocker in this report has an owner and passing evidence.

## Required owner approvals

| Approval | Owner | Required evidence |
|---|---|---|
| Isolated database target | Database owner | Sanitized URI identity, backup/cleanup proof, integration report |
| Razorpay sandbox | Finance/payment owner | Test credentials, webhook endpoint, amount/signature matrix |
| Google OAuth/branding | Google Cloud owner | Console screenshots/export and real test-account results |
| Render/monitoring | Deployment owner | Cold-start/readiness timings and rollback plan |
| FCM/Web Push | Notification owner | Provider config and device delivery matrix |
| Android devices | QA/device owner | Completed report 69 with device metadata/evidence |
| Signing/Play | Release owner | Fingerprint, keystore ownership and closed-testing approval |

## Final Stage 4 readiness

**Not ready.** Stage 3 produced a stable local debug artifact and complete local route evidence, but material database, financial, provider, device, dependency and standard-sync gates remain open. Wait for explicit project-owner approval before starting Stage 4.

## Stage 3 continuation — exact handoff actions

The following actions are the only owner inputs still needed to continue the existing Stage 3 verification:

### Isolated MongoDB

Either provide an Atlas URI that satisfies the current allowlist, or start a disposable local daemon on loopback port 27018 and execute:

```powershell
$env:PHASE_2_1_MONGO_URI = 'mongodb://127.0.0.1:27018/VrindavanSarthi'
$env:PHASE_2_1_ALLOW_LOCAL_MONGO = 'true'
$env:PHASE_2_1_LOCAL_CONFIRMATION = 'VrindavanSarthi-local-isolated'
cd F:\vrindavan-sarthi\backend
node --test tests/phase2-reservation.integration.test.js tests/phase3-modification.integration.test.js tests/phase4-4-expiration.integration.test.js tests/phase4-4-payment-reconciliation.integration.test.js tests/phase4-5-notification.integration.test.js
```

The local daemon must be disposable, bound only to `127.0.0.1`, use no production `MONGO_URI`, and be stopped after evidence is captured.

### Razorpay

Provide test-mode-only values through the private backend shell/environment. Verify `RAZORPAY_KEY_ID` begins with `rzp_test_`, provide its matching test secret, configure a test webhook secret, and confirm the dashboard endpoint is the Razorpay test environment. Do not paste any secret into chat or reports. After this action, execute the payment integration matrix against synthetic bookings only.

### OAuth, push and devices

- Google Cloud owner: verify branding, exact HTTPS redirect URI/origin, production backend hostname and Android App Link association using the Play App Signing fingerprint.
- Notification owner: authorize one synthetic FCM device and one browser Web Push subscription for delivery testing; never use a real customer/partner recipient.
- Device owner: connect the allocated phones, enable USB debugging, provide `adb devices -l`, and complete report 69.

The `npm run cap:sync:verified` workflow is now the reproducible host-equivalent for this machine; it calls the narrow `os.userInfo` workaround and verifies copied assets, app ID, webDir and all four native plugin modules. It does not change release signing or versioning.
