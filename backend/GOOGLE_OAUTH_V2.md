# Google OAuth V2 deployment notes

Google OAuth V2 supports separate website and Android handoff contracts. The
website keeps its existing fragment-based one-time code contract. Android V2
uses a configured HTTPS App Link and a client-bound one-time code. This backend
phase does not migrate the existing Android client; V2 must never fall back to
the legacy JWT-bearing callback.

## Backend configuration

Configure values independently in staging and production secret/config stores;
never put credentials in source control:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_OAUTH_V2_CALLBACK_URI`: fixed HTTPS URL ending in
  `/api/auth/google/v2/callback`, registered with the same Google OAuth client.
- `GOOGLE_OAUTH_V2_WEB_CALLBACK_URL`: fixed HTTPS website URL ending in
  `/auth/google/callback`.
- `GOOGLE_OAUTH_ANDROID_CALLBACK_URL`: optional until the Android App Link is
  ready. When configured, it must be one absolute HTTPS URL with a DNS hostname
  and a non-root callback path. It rejects credentials, query strings,
  fragments, non-default ports, localhost, IP literals, whitespace,
  backslashes, and encoded path separators. The complete URL is the exact
  server-side allowlisted destination; Android requests cannot supply or alter
  it. Missing or invalid Android configuration disables Android V2 only and
  leaves website V2 available. This is the Android client's return URL,
  separate from Google's backend callback in `GOOGLE_OAUTH_V2_CALLBACK_URI`.

The locked `google-auth-library` 10.9.1 declares Node.js `>=18`. Verify the
staging/runtime major version is at least 18 before deployment. This phase does
not change the production runtime.

## Website contract

The website starts `GET /api/auth/google/v2/start` through its existing
same-origin `/api` proxy. It sends `client=web`, a 43-character S256
`code_challenge`, `code_challenge_method=S256`, and optional safe internal
`redirect_path`. The backend stores only hashes of generated state and OIDC
nonce and binds the website client, fixed callback, PKCE challenge, expiration,
and status in its OAuth transaction.

After Google ID-token verification, the server redirects to the fixed website
callback with the one-time code in the existing URL fragment. The website
continues to exchange with HTTPS POST JSON
`{ "client": "web", "code": "…", "code_verifier": "…" }` at
`/api/auth/google/v2/exchange`. Website behavior is unchanged.

## Android contract (backend support only)

Android starts `GET /api/auth/google/v2/start` with:

- `client=android`
- `code_challenge=<43-character S256 challenge>`
- `code_challenge_method=S256`
- `client_transaction_id=<43-character base64url identifier>`
- Optional safe internal `redirect_path`

The future native client must generate the identifier from 32 cryptographically
random bytes. It is only a correlation value and never authorizes exchange; the
PKCE verifier remains private to the app. The server binds the ID to the
Android client, validated server-configured callback, PKCE challenge, state
hash, nonce hash, expiry, and transaction status. Client-supplied callback URL
parameters are rejected. The backend creates the state and nonce, and verifies
Google's signed ID token, issuer, audience, expiry, nonce, stable subject, and
verified email before issuing a handoff.

On success the backend redirects only to the exact configured
`GOOGLE_OAUTH_ANDROID_CALLBACK_URL` with query parameters `code` (the one-time
handoff code) and `client_transaction_id` (the matching identifier). Safe
errors use `error` and that same identifier. The URL never contains a JWT,
Google token, PKCE verifier, client secret, or database ID. Responses use
`no-store` and `no-referrer` headers.

The Android client exchanges by HTTPS POST to
`/api/auth/google/v2/exchange` with:

```json
{
  "client": "android",
  "code": "<one-time-handoff-code>",
  "client_transaction_id": "<matching-client-ID>",
  "code_verifier": "<original-PKCE-verifier>"
}
```

The server hashes the code, requires `client=android` and the exact transaction
ID, validates the verifier's S256 challenge and handoff expiry, and atomically
consumes the handoff. A web exchange cannot consume an Android transaction and
an Android exchange cannot consume a web transaction. Wrong clients, IDs, or
verifiers, expired codes, and replays return a generic invalid-handoff error.
The existing JWT is returned only in the successful HTTPS JSON response body.
State transactions expire after five minutes; handoff codes expire after two
minutes and are single-use. MongoDB TTL deletion is housekeeping only; explicit
date predicates enforce expiry.

## Identity, account linking, and indexes

Google users are matched by stable Google `sub`, never by email alone. Google
email must be verified. An existing email without a matching linked Google
subject requires explicit account linking; linking remains unavailable until a
recent reauthentication/step-up flow is implemented. Partner/admin role and
account status checks are preserved.

`User.googleId` uses a unique sparse index to prevent concurrent duplicate
subjects. Before enabling indexes in an environment, do a read-only duplicate
check for non-empty `googleId` values. Stop for human review if duplicates
exist; do not merge or rewrite users automatically. Startup initializes the
OAuth transaction indexes, including the unique partial client transaction ID
index. Review index creation in staging before enabling traffic. No migration
or database connection is part of this phase.

## Android domain and signing prerequisites

Do not enable Android V2 until the app owner confirms control of the HTTPS
domain and callback path. Publish a valid
`/.well-known/assetlinks.json` associating the domain with package
`com.vrindavansarthi.app`. Obtain the SHA-256 fingerprint for the Play App
Signing certificate from Play Console; a local debug or upload-key fingerprint
is not a substitute. The Android client still needs an approved secure
PKCE-verifier storage and callback implementation. This phase does not publish
assetlinks, configure a domain, or assume any signing fingerprint.

## Staging verification and rollout

1. Configure staging-only Google credentials, the backend Google callback, and
   website callback. Leave the Android callback unset until domain ownership,
   path, App Links association, and signing fingerprint are confirmed. Confirm
   Google callback registration out of band.
2. Perform the read-only duplicate `googleId` check and review required indexes
   in staging. Use a database user restricted to staging.
3. Deploy backend support to staging only after approval. Run mocked tests,
   then a separately approved real staging website Google flow.
4. Deploy the website client to staging and verify login, cancellation,
   expired/replayed state, URL cleanup, PKCE exchange, `/auth/me`, logout, and
   unchanged email/password and OTP flows.
5. After Android client implementation, configure a staging-owned HTTPS
   callback and App Links association. Test cold/warm launch, correct and wrong
   transaction IDs, wrong verifier, expiration, and replay on staging only.
6. For production rollout, repeat index/data preflight and human review. Deploy
   backend support before clients, and enable the Android callback only after
   the verified App Link and Android client are ready.

Keep the legacy route only for clients not yet migrated. V2 never falls back to
it. If V2 is disabled, disable the affected sign-in entry point or show an
unavailable message; never restore JWT-bearing URLs as rollback behavior. No
production configuration, database, service, or deployment was changed by this
backend implementation phase.
