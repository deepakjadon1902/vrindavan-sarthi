# Stage 2 External Configuration and Manual Verification Checklist

This checklist is intentionally not executed against external consoles or production services by this task. It records the exact owner actions needed to close the remaining gates without weakening OAuth, RBAC or notification security.

## A. Google OAuth client and branding

Owner: Google Cloud project administrator for the VrindavanSarthi project.

1. In Google Auth Platform → Branding, verify:
   - App name is `Vrindavan Sarthi`.
   - The approved Vrindavan Sarthi logo is used.
   - Support email and developer contact email are owned monitored addresses.
   - Authorized domains contain only the approved website/backend domains.
   - The consent-screen privacy-policy and terms links resolve to the approved public pages.
2. In Audience, confirm the intended testing/publishing state and add only authorized closed testers while the app is in testing.
3. In the Web OAuth client, add the exact backend provider redirect URIs, including the path and port:
   - Local: `http://localhost:5001/api/auth/google/v2/callback`
   - Production: `https://<actual-backend-host>/api/auth/google/v2/callback`
   - Keep the legacy `/api/auth/google/callback` only if the legacy flow is intentionally retained and still tested.
4. Add the exact authorized JavaScript origins for the deployed website and approved local website, for example:
   - `http://localhost:8081`
   - `https://<actual-production-frontend-host>`
   Do not add a callback path to the origins list.
5. Do not add `http://localhost:8081/api/auth/google/v2/callback` as the backend callback. That was the local port mismatch corrected in `backend/.env`.
6. After saving, perform website sign-in, cancellation, expired callback, logout, account switching and Android external-browser return with an authorized test account. Confirm no token/code appears in the final URL or browser history.

## B. Local/runtime environment ownership

The local development values now align with the running processes:

- Backend V2 callback: `http://localhost:5001/api/auth/google/v2/callback`
- Website handoff callback: `http://localhost:8081/auth/google/callback`
- Local HTTP opt-in remains development-only through `OAUTH_V2_ALLOW_LOCAL_HTTP=true`.

Restart the backend after changing `.env`; do not copy local HTTP values into production. Production Render variables must use HTTPS and the exact deployed backend callback. Do not expose or commit `GOOGLE_CLIENT_SECRET`.

## C. Render cold-start verification

Owner: deployment/hosting administrator.

- Confirm the deployed `/api/health` endpoint is used for liveness and `/api/readiness` is used for dependency readiness.
- Confirm the chosen Render plan, sleep behavior, health-check interval and minimum-instance policy are acceptable for the booking/authentication SLA.
- Measure first request after sleep, readiness transition and two sequential read-only retries from website and Android.
- Confirm no mutation is replayed during wake-up or timeout.
- Record the service URL and observed timings in the release register. No hosting setting was changed by Stage 2.

## D. Web Push and Android FCM

Owner: notification/provider administrator.

- Web: configure and validate the approved `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` and `WEB_PUSH_VAPID_SUBJECT` on the backend; never commit private keys.
- Android: configure the approved Firebase project, `google-services.json`/native Firebase setup and backend FCM service-account variables according to the existing provider implementation. Confirm the package id matches the app, then rebuild.
- Test permission grant/deny, channel creation, foreground, background/locked delivery, tap/deep-link, logout, account switching, token rotation, invalid-token revocation and deduplication on a physical Android device.
- Confirm the UI reports unconfigured/denied delivery honestly and does not claim guaranteed delivery.

## E. Profile image storage and device verification

- Confirm the configured image-storage provider is available in the target environment and accepts the existing `avatar`/`profilePicture` normalization path.
- On website and physical Android: choose PNG/JPEG/WebP, verify progress/disabled state, save, refresh, sign out/in and restart the app.
- Verify the Google profile image appears after first Google registration and that a later user-uploaded image is not overwritten by a subsequent Google login.
- Verify image ownership by trying to read/update another account’s profile endpoint; the authenticated user must remain the only owner.

## F. Stage 3 dependencies deliberately left open

- Isolated MongoDB sandbox/production-like integration.
- Razorpay sandbox order, verify, webhook, cancellation/refund and reconciliation flows.
- Real provider credentials, physical Android device matrix and production deployment.

