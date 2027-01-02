# Android production frontend preparation

The Android app packages local Capacitor web assets. Do not build a release AAB from previously synchronized or website-mode assets.

## Supply the API base URL

The Android Vite mode requires `VITE_API_BASE_URL`. It must be an HTTPS URL for the approved Render host and `/api` path. The URL is public configuration, not a credential.

Keep `.env.android` local and ignored. In a clean checkout or CI job, supply `VITE_API_BASE_URL` as a process/job environment variable. Vite gives process environment variables precedence over `.env.android`; do not put secrets in this variable. A file named `android.env` is not loaded automatically by Vite, so do not rely on it for this build.

PowerShell example from `frontend`:

```powershell
$env:VITE_API_BASE_URL = 'https://vrindavan-sarthi-gla3.onrender.com/api'
npm run android:prepare
```

CI should set the same variable for the Android preparation job, then run `npm ci` and `npm run android:prepare`. Do not print the environment variable in logs.

## Prepare release web assets

`npm run android:prepare` runs `vite build --mode android` and then `cap sync android`. The Vite config rejects a missing, relative, malformed, non-HTTPS, credential-bearing, wrong-host, or wrong-path API URL before bundling. API requests and Google OAuth both read the same `API_BASE_URL` exported by `src/lib/api.ts`.

The Android web bundle receives a non-secret build-mode marker during Vite bundling. The Android Gradle `preReleaseBuild` task requires that marker, so a release build fails if assets are absent or were synchronized from website/development mode. Run `npm run android:prepare` again after changing the frontend source or Android API configuration.

Native booking alarms also require the Firebase Android configuration at
`frontend/android/app/google-services.json`. It is intentionally ignored from
source control; provide the approved file through the local secure build or CI
secret before running any Android build. Gradle now fails closed when this file
or the `com.vrindavansarthi.app` client is missing instead of producing an APK
that crashes when notifications are enabled.

Website builds continue to use their existing relative `/api` behavior. The Android preparation command is independent of the website build and does not deploy or contact the backend.

## Upload key and signed Android App Bundle

No release keystore or release signing configuration was found in this checkout. The release Gradle task is wired to fail closed until all four values below are supplied through a secure local/CI secret environment; it never falls back to the debug key:

- `VRS_UPLOAD_STORE_FILE` — absolute path to the upload keystore, stored outside this repository.
- `VRS_UPLOAD_STORE_PASSWORD`
- `VRS_UPLOAD_KEY_ALIAS`
- `VRS_UPLOAD_KEY_PASSWORD`

For a new Play app, use Play App Signing and create a separate RSA upload key. With a JDK `keytool` available, this command prompts interactively for the passwords and certificate details, so do not put passwords on the command line:

```powershell
keytool -genkeypair -v -keystore "$env:USERPROFILE\Documents\VrindavanSarthi-upload-key.jks" -alias vrindavan-sarthi-upload -keyalg RSA -keysize 4096 -validity 10000
```

Store the keystore and recovery copy in encrypted, access-controlled storage outside source control. Keep the passwords in a password manager or CI secret store. Do not email the key, add it to this repository, or log the four environment values. Register the upload certificate in Play Console and keep the Google Play App Signing certificate separate; the latter is needed for verified Android App Links.

After supplying the four values securely, the production AAB command is:

```powershell
Set-Location F:\vrindavan-sarthi\frontend
npm.cmd run android:prepare
Set-Location .\android
.\gradlew.bat bundleRelease
```

The release task also verifies the Android production asset marker. No signed release build or AAB was generated during this readiness work.

## Android Google OAuth V2

Android Google sign-in uses `@aparajita/capacitor-secure-storage` pinned to `8.0.1`, which supports the installed Capacitor 8 line. On Android it encrypts values with AES-GCM and a key held by Android Keystore, then stores the encrypted values in app-specific SharedPreferences. The plugin's web implementation uses unencrypted browser storage, so the Android OAuth wrapper refuses to invoke it unless Capacitor reports the `android` platform. The verifier and handoff code are never written to localStorage, sessionStorage, Zustand state, logs, or URL parameters other than the backend-mandated one-time handoff code in the App Link callback. Android uninstall removes the app-specific data. This protects stored values at rest but does not protect a device after the app has been unlocked by a compromised OS or malware with app-process access.

The plugin's preference file is excluded from both legacy Android backup and Android 12+ cloud backup/device transfer. This prevents encrypted ciphertext from being restored without the corresponding app-install Keystore key.

The client generates a 32-byte cryptographic PKCE verifier and computes its S256 challenge. It separately generates `client_transaction_id` from 32 cryptographic random bytes. One secure-storage record binds the verifier, transaction ID, internal redirect path, expiry and (after callback) handoff code. The initial transaction expires after five minutes; after a callback arrives, the local handoff record expires within the backend's two-minute handoff window. A valid pending transaction is not silently replaced. The client starts `GET /api/auth/google/v2/start` with `client=android`, S256 challenge fields and the transaction ID. It exchanges by HTTPS POST to `/api/auth/google/v2/exchange` with `client`, `code`, `client_transaction_id` and `code_verifier`. The JWT is accepted only from the HTTPS exchange response body and then passed through the existing auth-store `/auth/me` validation. If the user closes the browser without a provider callback, no session is created; the local transaction expires within five minutes and is cleared when the next sign-in attempt checks secure storage. A Browser open failure clears the newly stored transaction immediately.

### App Link enablement and release configuration

The current Android intent filter and public association use the `.in` callback
host and `/auth/android/callback.html` path. The local ignored
`.env.android` file is configured with the same public values so the Android
bundle includes the secure Google entry point. A production/CI build must set
the same values explicitly; they are public build configuration, not secrets.
The backend must also set the exact matching `GOOGLE_OAUTH_ANDROID_CALLBACK_URL`
in Render. If either side is missing, the OAuth route fails closed and no
session or permission is granted; there is no legacy JWT-bearing fallback.

To enable Android V2 later, configure both values in the local ignored Android environment file or the Android CI job environment:

- `VITE_ANDROID_OAUTH_CALLBACK_URL=https://vrindavansarthi.in/auth/android/callback.html`
- `VITE_ANDROID_OAUTH_APP_LINK_VERIFIED=true`: set only after the HTTPS domain, exact Android intent filter and deployed Digital Asset Links association have been verified.

The Android manifest contains an `android:autoVerify="true"` VIEW filter with
HTTPS scheme and this exact callback host and path. The Android Vite build
checks that the manifest filter matches the configured callback before
allowing the verified flag to enable sign-in.

The domain owner must host `assetlinks.json` at `https://<confirmed-host>/.well-known/assetlinks.json`, with the Android relation, package `com.vrindavansarthi.app`, and the SHA-256 fingerprint of the **Play App Signing** certificate from Play Console. Do not use a guessed fingerprint, debug certificate, or upload-key fingerprint in place of the Play App Signing fingerprint. Confirm the association using Android's App Links verification tooling on a staging build before setting the verified flag.

### Staging verification sequence

1. Confirm the callback host/path with the domain owner and configure the same exact callback in staging backend settings. Keep production settings untouched.
2. Publish the staging `assetlinks.json` with the Play App Signing certificate fingerprint when available, and verify the domain association on a staging device.
3. Add the matching verified Android intent filter, then set the two Android OAuth build variables in the staging build environment. Keep them unset for any build without verified App Links.
4. Verify cold and warm callback launches, cancellation, expired and replayed handoffs, wrong transaction IDs, malformed callback URLs, transient exchange failures, and process-death recovery against staging with mocked provider behavior first. Do not log callback URLs or OAuth material.
5. Verify the callback carries only the single-use handoff code and transaction ID; verify the exchange POST returns the JWT only in its response body; then verify `/auth/me`, logout, and the unchanged email/password and OTP flows.

### Legacy OAuth callback status

The current app source does not mount `NativeOAuthDeepLinkHandler` or route to `LegacyNativeOAuthCallback`; both legacy paths fail closed, and the Android manifest has no custom-scheme callback intent filter. The `custom_url_scheme` string resource remains in the project but does not register an intent filter by itself. Older APKs already installed on devices may still contain the previous JWT-bearing callback behavior; users must update to a secure build, and the old client flow must not be re-enabled as a fallback.
