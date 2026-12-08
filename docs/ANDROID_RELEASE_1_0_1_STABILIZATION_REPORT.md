# Vrindavan Sarthi Android 1.0.1 stabilization report

Engineering run on 7 December 2026. Target package: com.vrindavansarthi.app.

## A. Executive summary

**The Android 1.0.1 UI and security candidate is prepared for Internal Testing.** Section R gives the current rollout for Google Sign-In, and section Q signs the verification pilot or the Google-enabled bundle after the applicable checks.

The website APK was retained byte for byte. Android builds use an independent, filtered web output and a native packaging check. The production database, billing and payment credentials, deployments, and Play tracks were untouched.

## B. Baseline

- Clean main tracking origin/main at 13b1b20b869ef9a8c6eff84ba46bac2ee1e9edf9. Repository and nested instruction-file searches found no applicable AGENTS.md. The attachment directory contained the written directive only, with no separate screenshot files.
- Installed Capacitor CLI, core, and Android 8.6.2. App 8.1.2, Browser 8.0.5, Aparajita Secure Storage 8.0.1. Vite 5.4.21, Vitest 3.2.7, Playwright 1.59.1. Node 24.11.1, npm 11.6.2, Java 21.0.13, AGP 8.13.0, and Gradle 9.5.1. minSdk 24, compileSdk 36, targetSdk 36.
- Frontend baseline Vitest passed 125 tests across 14 files. ESLint reported 16 warnings and zero errors. Baseline website and Android frontend builds passed with two CSS syntax warnings each. Baseline backend had 38 reservation/security unit cases and 19 isolated OAuth/index cases passing.
- PowerShell blocked npm.ps1 under the host execution policy. npm.cmd ran the existing scripts. The Gradle wrapper attempted a distribution download that the sandbox blocked. The installed Gradle 9.5.1 distribution worked offline and was used for native checks.

## C. Root-cause analysis

| Issue | Severity | Root cause and correction | Evidence |
| --- | --- | --- | --- |
| A/B · Status and navigation bars | High | Baseline index.html:5 requested viewport-fit=cover. Capacitor 8.6.2 SystemBars defaulted to CSS mode. The newer WebView branch passed real insets into the page, where the fixed navbar, panel sidebars, and standalone authentication views positioned themselves at the unpadded viewport edges. The older branch applied native padding. capacitor.config.ts:6, vite.config.ts:10, MainActivity.java:10 and AndroidManifest.xml:19 configure native inset ownership for the complete WebView and resize for the IME. | Generated viewport metadata and config inspected. Native debug compiled. Device verification pending. |
| C · Recent Bookings | High | Baseline Profile.tsx:622–635 placed a truncating name and an unbounded shrink-resistant status in one horizontal row. Profile.tsx:617 and index.css:188 give details a flexible minimum width and move the status below whenever it needs another line. BookingReference preserves the exact string and copies it independently of the booking link. | Browser uses a 107-character reference, a long property name, and the real long status label. |
| D · Authentication | High | Baseline Login.tsx:203 and :299 combined fixed spacing and competing actions. Standalone auth routes used viewport-height spacing with few keyboard accommodations. Login.tsx, Register.tsx, ForgotPassword.tsx, ResetPassword.tsx, and AdminLogin.tsx use a scrollable document, compact spacing, labelled autofill fields, and wrapping action rows. | Browser short-viewport checks and existing account-flow tests. Gboard and native autofill remain pending. |
| E · Google sign-in | High | Baseline Android V2 already implemented browser handoff and private PKCE storage. The build gate had no matching verified App Link manifest entry or enabled build settings. Partner entry was absent, the Android eligibility rules needed to be enforced at callback and exchange, and authStore persisted the session in WebView localStorage. Added the narrow HTTPS App Link, partner entry, server eligibility, provider PKCE, and encrypted native session storage. | Isolated OAuth/index tests and secure-storage mocks. Real Google/Play flow blocked on owner configuration. |
| F · Shared mobile layout | Medium | Baseline off-screen sidebars remained focusable and split their available height between independently scrolling navigation and a footer. Some fixed dialogs could extend outside short viewports. PartnerLayout, AdminLayout, the site Navbar, and shared dialog components constrain these surfaces and give drawer contents one scrolling region. | Browser panel and dialog reachability checks. Device Back and gesture interaction remain pending. |
| J · APK payload | High | Baseline web and Android builds shared dist, and Vite copied all of public, including the website APK and update metadata. Native download suppression relied on an optional browser storage marker. vite.config.ts:10, app/build.gradle:13, and AndroidApkDownloadPrompt.tsx:12 filter Android output, reject injected APK assets, and gate the prompt on the Capacitor runtime. | Web hash comparison, generated asset scan, debug archive scan and Gradle guard. |
| CSS syntax | Medium | Tailwind generated the important variant of a grouped media rule containing .container and emitted two selector-free rules. index.css gives the container override its own media block; the original mobile style rules apply independently. | Regenerated Tailwind output has no selector-free rule. |
| Startup and networking | Medium | A 30-second API limit could expire during the documented roughly one-minute Render Free wake-up. Android API requests now allow 75 seconds; the existing site limit is 30 seconds. Native session refresh tolerates transient network errors and clears rejected sessions. | Configuration and code review. Production cold-start timing was not probed. [Render Free compute](https://render.com/docs/free) |

## D. Modified files

| Files | Purpose |
| --- | --- |
| frontend/.gitignore, frontend/eslint.config.js | Ignore generated Android, baseline and browser-test output. |
| frontend/capacitor.config.ts, frontend/vite.config.ts | Native inset mode, separate web asset directory, Android build marker, platform-specific viewport metadata and filtered public assets. |
| frontend/android/app/build.gradle | Version 2 and 1.0.1; reject APK payloads and stale web output. |
| frontend/android/app/src/main/AndroidManifest.xml, frontend/android/app/src/main/java/com/vrindavansarthi/app/MainActivity.java, frontend/android/app/src/main/res/values/styles.xml | Resizable IME viewport, exact HTTPS App Link, edge-to-edge opt-in and navy native system-bar backing. |
| frontend/android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java, frontend/android/app/src/androidTest/java/com/vrindavansarthi/app/WindowInsetsTest.java | Replace the template package assertion with a native WebView bounds regression. |
| frontend/public/auth/android/callback.html, frontend/vercel.json | Browser fallback and no-store, no-referrer response headers for the App Link callback. |
| frontend/public/.well-known/assetlinks.json | Digital Asset Links statement for com.vrindavansarthi.app with the three owner-supplied candidate Play app-signing certificates. |
| frontend/src/index.css, frontend/src/components/ui/dialog.tsx, frontend/src/components/ui/alert-dialog.tsx | Share viewport, booking, status and short-dialog sizing rules and fix generated CSS syntax. |
| frontend/src/components/shared/BookingReference.tsx | Wrap and copy complete references without nesting buttons in links. |
| frontend/src/pages/user/Profile.tsx, frontend/src/pages/user/MyBookings.tsx, frontend/src/pages/user/BookingDetail.tsx, frontend/src/pages/user/BookingConfirmation.tsx | Responsive booking previews, lists and detail/confirmation references. |
| frontend/src/pages/partner/PartnerBookings.tsx, frontend/src/pages/admin/ManageBookings.tsx | Allow long names, references, and statuses to wrap while retaining existing actions and the desktop table. |
| frontend/src/pages/partner/PartnerInventory.tsx | Provide a keyboard-accessible scroll region for the room occupancy matrix. |
| frontend/src/pages/partner/PartnerLayout.tsx, frontend/src/pages/admin/AdminLayout.tsx, frontend/src/components/layout/Navbar.tsx, frontend/src/hooks/useNavigationDismiss.ts | Responsive drawer widths, scrolling and dismissal, clear toggle and close controls, and partner/admin current-route semantics. |
| frontend/src/pages/Login.tsx, frontend/src/pages/Register.tsx, frontend/src/pages/ForgotPassword.tsx, frontend/src/pages/ResetPassword.tsx, frontend/src/pages/admin/AdminLogin.tsx, frontend/src/components/shared/PasswordInput.tsx | Standalone and partner login ergonomics, eligibility-gated Google entry, OTP and password autofill labels, and scrollable policy dialog. |
| frontend/src/components/AndroidApkDownloadPrompt.tsx, frontend/src/components/AndroidApkDownloadPrompt.test.tsx | Preserve the Android browser download and suppress the prompt in the native app. |
| frontend/src/store/authStore.ts, frontend/src/lib/androidAuthStorage.ts, frontend/src/lib/androidAuthStorage.test.ts, frontend/src/main.tsx | Explicit native persistence, safe legacy cleanup, auth restoration, and native Back dispatch. |
| frontend/src/lib/api.ts, frontend/src/lib/apiError.ts | Allow for slower Android startup requests and improve connectivity messages. |
| frontend/src/lib/oauth.ts, frontend/src/lib/androidOAuthV2.ts, frontend/src/components/AndroidOAuthV2Handler.tsx | In-app browser-to-app handoff, retry an abandoned attempt, preserve the login entry on errors, and commit the securely exchanged session. |
| backend/routes/googleOAuthV2.routes.js, backend/tests/google-oauth-v2.test.js | Android provider PKCE and authoritative account eligibility plus isolated regression coverage. |
| frontend/src/lib/androidOAuthV2.test.ts, frontend/src/pages/DeleteAccount.test.tsx, frontend/tests/android-release-responsive.spec.ts | Type and platform mock maintenance, plus multi-width and route regression coverage. |
| docs/ANDROID_RELEASE_1_0_1_STABILIZATION_REPORT.md | Release evidence, owner procedure, and outstanding verification. |

No npm dependency or lockfile changes. AndroidX and Capacitor APIs are supplied by the existing dependency graph.

## E. Android safe-area architecture

AndroidX opts the activity into edge-to-edge and Capacitor SystemBars owns window insets. The Android-only HTML transform omits viewport-fit=cover, which keeps both legacy and current WebViews on Capacitor's native-padding path. Its listener measures visible system bars and cutouts on each dispatch, applies measured bounds to the native container, and zeros the applied bar insets for the WebView. CSS fixed and sticky elements, portals, toast viewports, and normal content all use the resulting WebView bounds. The site retains its viewport metadata. [Capacitor SystemBars 8](https://capacitorjs.com/docs/v8/apis/system-bars) · [Android WebView insets](https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets)

An explicit adjustResize enables the Android IME path. The native container moves its bottom boundary to match the docked IME and the forms scroll with the resulting viewport. The expected behavior covers three-button navigation, gesture navigation, landscape side insets, and display cutouts through the same native measurements. Navy native bar backing and light system icons work independently of the page background. Android Back dispatches Escape so a supported drawer or dialog can close before the existing browser-history fallback. Physical validation of IME, icons, bars, and rotation is pending. [Android edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge)

## F. Responsive and native UX audit

- Public screens covered by source or browser audit include the public navigation shell, home, hotel/taxi/tour listing routes, account and contact pages, login and recovery, profile, bookings, booking details, and confirmation. Browser tests cover actual long booking names and identifiers, plus reachable OTP, password, and recovery controls. They do not submit a live booking or payment.
- Partner navigation covers the dashboard, properties, cab listings, room inventory, rates, availability, bookings, scan, payments, bank details, terms, profile, and notices. Admin navigation covers its dashboard, properties, inventory, availability, fares, tours, partners and approvals, bookings, scan, payment and payout pages, channel manager, operations, commerce, account deletion, careers, audit, support, roles, policies, and settings. The calendars already expose a mobile list; the wide matrices have contained scrolling.
- Shared layout changes apply to customer, partner, and admin surfaces in the same application. The browser matrix uses fixtures and does not validate workflows that require populated maintenance, payments, or live inventory records.
- QR camera lifecycle tests cover start, stop, denial and unavailable hardware with mocks. Location, native picture selection, scan permission behavior, payment-app handoffs, and browser/Activity transitions still need devices. The web push worker is scoped to notification handling and has no APK pre-cache list.
- The four original production screenshots were unavailable in this workspace. Local Chromium reproduced the compressed booking on the baseline build. The captures below show the same 320px fixture before and after. Physical bar overlap can only be evaluated on Android.

| Browser evidence | Before | After |
| --- | --- | --- |
| Recent Bookings | [Baseline card](../frontend/test-results/stabilization-baseline/recent-booking-320-before.png) | [Responsive card](../frontend/test-results/final-web/tests-android-release-resp-7d74f-tus-across-the-width-matrix/recent-booking-320.png) |
| Password login | [Baseline form](../frontend/test-results/stabilization-baseline/login-320-before.png) | [Responsive form](../frontend/test-results/final-web/tests-android-release-resp-0d1ac-ll-widths-and-short-heights/login-320.png) |
| Short-screen sign-out | | [Partner sidebar](../frontend/test-results/final-web/tests-android-release-resp-fd2ba-tion-work-on-a-short-screen/partner-navigation-320.png) · [Admin sidebar](../frontend/test-results/final-web/tests-android-release-resp-3f134-tion-work-on-a-short-screen/admin-navigation-320.png) |

## G. Google authentication

The implementation uses Capacitor Browser with the existing web-server OAuth client and an HTTPS Android App Link. Android Credential Manager was considered. The existing V2 flow already provided a maintained system browser, provider ID-token validation, and a private handoff, so it can use the current OAuth client, deployment, and identity model without introducing a plugin or another identity provider. [Google web server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) · [Android Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg)

1. The Android app generates a CSPRNG transaction ID and an S256 PKCE verifier in encrypted storage. The backend derives a separate provider S256 verifier from the transaction state and a server-only secret. The Google request carries the challenge.
2. The backend matches hashed state, atomically claims the transaction, exchanges the Google code, and verifies the ID-token signature, issuer, audience, expiry, nonce, verified email and stable subject. Transactions expire after five minutes.
3. The configured HTTPS App Link carries only a two-minute, single-use handoff code and transaction ID. The app checks the exact scheme, host, path and parameter shape, then exchanges the handoff over HTTPS with the original verifier. The backend issues the application token in a successful JSON response and rechecks eligibility when it consumes the handoff.
4. The client stores the session with the existing Android Keystore-backed Capacitor plugin. An abandoned browser attempt can be restarted explicitly, or a delivered handoff can resume after app restart within its expiry.
5. Recognized accounts resolve by Google subject. An email collision without a matching subject requires explicit linking. Existing credentials remain available. The current linking endpoint requires future step-up support and returns 501; a password-only partner cannot become Google-eligible through an email match. Existing approved, already-linked partners are eligible, and the dedicated partner entry cannot register a new account. New customer accounts receive only the user role. Suspended users, non-approved partners and admins are rejected for Android OAuth.
6. The production Android build flag is still off. A local association file now contains the three candidate fingerprints supplied by the owner. Live HTTPS probes on 8 December 2026 found an apex-to-www redirect on both required paths. Play certificate confirmation, direct apex serving, and end-to-end Google verification remain pending. The owner steps are below.

## H. Security and data integrity

- Backend tests use in-memory OAuth stores, model doubles, or mocked hooks. The 38 baseline security/reservation checks cover protected authentication, partner-owned booking and payment scope, inventory ownership, admin permissions, and rejecting forged registration roles. The OAuth suite covers incorrect audience, invalid signatures and claims, cancellation, expiry, replay, conflicts, and Android partner eligibility. The customer-role browser fixtures directly access both staff URLs and verify the redirect.
- Source review confirms API authorization remains authoritative. The Android V2 gate is checked before token issuance and again at exchange. The website's existing OAuth callback and admin login are preserved.
- No MongoDB session, production data query, migration, seed, partner or customer record mutation, deployment, push, or Play publication was performed. Test browser network requests were intercepted or aborted. The database named test was treated as potentially production.
- Read-only Git filename and history checks found no tracked keystore or signing properties in the inspected patterns. No secret values or private key material were printed or moved. Play signing certificates and the upload certificate serve different purposes.

## I. Test execution matrix

| Test | Command | Environment | Result and limits |
| --- | --- | --- | --- |
| Baseline and final frontend suites | npm.cmd run test -- --maxWorkers=3 | Node and jsdom | See final count below. Secure storage, camera, account deletion and OAuth use test doubles. |
| ESLint and TypeScript | npm.cmd run lint and npm.cmd exec -- tsc --noEmit -p tsconfig.app.json | Local frontend | See final results below. A pre-existing test imported an OAuth type from the wrong module and was corrected. |
| Browser responsive matrix | npx.cmd --no-install playwright test tests/android-release-responsive.spec.ts --workers=2 --fully-parallel --reporter=line --output=test-results/final-web | Chromium with the compiled site and mocked API data | PASS, exit 0. Eight tests passed, zero failed or skipped. 320, 360, 375, 390, 393, 412, 430, 480, 600, 768, 1024 and 1440 CSS px for booking previews and login. 315–900px sample heights. Physical keyboard, system navigation and display density are outside this test. |
| Backend security and reservations | npm.cmd test | Model mocks, no DB | PASS, exit 0. 38 passed, zero failed or skipped. |
| Google V2 and index readiness | node --test tests/google-oauth-v2.test.js tests/oauth-v2-index-readiness.test.js | Loopback Express, in-memory storage and Google verification mocks | PASS, exit 0. 21 passed, zero failed or skipped. |
| Website and Android Vite builds | npm.cmd run build and npm.cmd run android:prepare | Local Vite and Capacitor CLI | Build and sync evidence listed below. |
| Debug APK and AAB | Gradle 9.5.1 --offline :app:assembleDebug :app:bundleDebug | Android SDK 36, existing local debug signer | PASS, exit 0. Uses the debug key for local validation. |
| Android instrumentation build | Gradle 9.5.1 --offline :app:assembleDebugAndroidTest | Local Gradle cache | BLOCKED, exit 1. AndroidX Test JUnit 1.3.0 and Espresso 3.7.0 were not in the offline cache. |
| Native device matrix | adb devices -l, emulator -list-avds | Android 7/10/12/13/14/15/16 | BLOCKED. No ADB device or configured AVD. Native data in the matrix below requires owner validation. |
| Signed release | :app:verifyAndroidReleaseSigning and :app:bundleRelease | Existing upload signer required | BLOCKED. The signing environment was not provisioned. |

## J. Release engineering

- Candidate metadata is versionCode 2 and versionName 1.0.1. Package and namespace use com.vrindavansarthi.app. Native SDKs remain 24/36/36. Android build validates the intended Render API origin and syncs it to the Android project. Verify that Play has never used version code 2 before upload.
- Android web output: frontend/dist-android. Synced web assets: frontend/android/app/src/main/assets/public. Website output: frontend/dist. Android source and synced assets are isolated from website APKs and the website update manifest.
- Debug APK: frontend/android/app/build/outputs/apk/debug/app-debug.apk. Debug AAB: frontend/android/app/build/outputs/bundle/debug/app-debug.aab. The owner signing command writes frontend/android/app/build/outputs/bundle/release/app-release.aab. The file already at that release path was inspected and contains the previous release, version code 1 and version name 1.0. Use the bundle generated by the successful 1.0.1 command below.
- The website public APK matched the original source. The Android asset-stage and debug archive verification results are recorded below. The release signing guard still requires the existing upload keystore outside this repository and all four environment variables.
- The historical wrapper download was restricted in this session. For offline builds, use the cached Gradle 9.5.1 executable if the wrapper cannot find its cached distribution.

## K. Mandatory owner actions

### 1. Verify Play version and retrieve the signing certificate

1. Select Vrindavan Sarthi in Play Console. In Latest releases and bundles or App bundle explorer, review all versions and confirm that version code 2 has never been uploaded.
2. Open App signing from App integrity or Manage Play app signing. Copy SHA-1 and SHA-256 from **App signing key certificate**. If a key rotation causes different devices to receive different app-signing keys, capture the applicable SHA-256 fingerprints for those keys as well.
3. Use the Play app-signing SHA-256 for Digital Asset Links. The SHA-1 is relevant for an Android OAuth client if Credential Manager is adopted later. The selected system-browser server flow uses the Web application OAuth client and needs no Android OAuth client or SHA-1 registration. [Play version inspection](https://support.google.com/googleplay/android-developer/answer/9844279) · [Android App Links certificate guidance](https://developer.android.com/training/app-links/faq)

### 2. Set up the website association and Google OAuth in approved environments

1. Confirm the three entries in [assetlinks.json](../frontend/public/.well-known/assetlinks.json) against the Play Console app-signing certificates for this package. Identify the current, previous, and post-quantum assignments and retain the certificates that sign builds delivered to supported devices. Then deploy the website artifact and configure the apex domain in Vercel to serve the Production deployment directly. Replace the live blanket apex-to-www redirect with the path-aware redirect already prepared in the repository. Verify that the association URL returns unauthenticated HTTPS 200 with application/json and that the callback URL serves its HTML directly. Both URLs must be served without redirects. [Android association requirements](https://developer.android.com/training/app-links/configure-assetlinks) · [Vercel domain redirects](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)

2. In Google Cloud Console, open Google Auth Platform → Clients. Select the existing **Web application** OAuth client used by the backend. In its authorized redirect URIs register https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/callback if absent. Preserve existing web-client settings. If the Google audience is External and Testing, include the intended Google test accounts. Leave the Android App Link out of Google's authorized redirect URI list because it is the second hop.
3. In the approved environment's secret store, confirm GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET belong to that client, GOOGLE_OAUTH_V2_CALLBACK_URI equals the registered backend URI, and GOOGLE_OAUTH_V2_WEB_CALLBACK_URL remains the existing fixed web callback. Set GOOGLE_OAUTH_ANDROID_CALLBACK_URL to https://vrindavansarthi.in/auth/android/callback.html only after association verification and approval.
4. Use an isolated environment for the first live backend OAuth test. Verify the transaction and User googleId unique indexes and check for existing duplicate subjects read-only before production rollout. Review backend/GOOGLE_OAUTH_V2.md for the existing index and web contract notes. The release-mode client accepts only the designated production Android API. An isolated Android staging build requires its own reviewed endpoint and App Link configuration. Obtain approval before changing Render or Vercel settings or deploying backend changes.
5. On a Play-signed install, run the App Links verification commands below. If version 1 lacks the manifest filter, verify the public association against package and signing SHA-256 first, then verify installed app dispatch when the new internal build is available. Check that the owning domain is verified and that the callback is routed into this app.
6. Build the OAuth-enabled candidate in the owner shell only after confirming the backend and website association. The two VITE variables are public build settings. The compiler enforces an exact match to the verified manifest filter.

~~~powershell
adb shell pm verify-app-links --re-verify com.vrindavansarthi.app
adb shell pm get-app-links com.vrindavansarthi.app
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'https://vrindavansarthi.in/auth/android/callback.html'

Set-Location -LiteralPath 'F:\vrindavan-sarthi\frontend'
$env:VITE_ANDROID_OAUTH_CALLBACK_URL = 'https://vrindavansarthi.in/auth/android/callback.html'
$env:VITE_ANDROID_OAUTH_APP_LINK_VERIFIED = 'true'
npm.cmd run android:prepare
if ($LASTEXITCODE -ne 0) { throw 'Android web build or sync failed' }
~~~

[Configure App Links associations](https://developer.android.com/training/app-links/configure-assetlinks) · [Verify Android App Links](https://developer.android.com/training/app-links/verify-applinks) · [Google OAuth authorized redirects](https://developers.google.com/identity/protocols/oauth2/web-server)

### 3. Sign and inspect the bundle

Set VRS_UPLOAD_STORE_PASSWORD and VRS_UPLOAD_KEY_PASSWORD through the existing secure local or CI injection mechanism. Use the current keystore and alias. Run the following from the frontend directory after npm.cmd run android:prepare.

~~~powershell
$env:VRS_UPLOAD_STORE_FILE = 'F:\VRS-Secure-Keys\vrindavan-sarthi-release.jks'
$env:VRS_UPLOAD_KEY_ALIAS = 'vrindavan-sarthi'
Push-Location -LiteralPath '.\android'
try {
    .\gradlew.bat :app:verifyAndroidProductionApiAssets :app:verifyAndroidPackagedAssets :app:bundleRelease
    if ($LASTEXITCODE -ne 0) { throw 'Android release build failed' }

    $vrsBundle = Join-Path $PWD 'app\build\outputs\bundle\release\app-release.aab'
    jarsigner -verify $vrsBundle
    if ($LASTEXITCODE -ne 0) { throw 'AAB signature verification failed' }
    $vrsBundleEntries = jar tf $vrsBundle
    if ($LASTEXITCODE -ne 0 -or ($vrsBundleEntries | Where-Object { $_ -match '(?i)\.apk$|android-app-update\.json$' })) {
        throw 'Unexpected APK or website updater in AAB'
    }
    if (Get-Command bundletool -ErrorAction SilentlyContinue) {
        bundletool validate "--bundle=$vrsBundle"
        if ($LASTEXITCODE -ne 0) { throw 'Bundle validation failed' }
        bundletool dump manifest "--bundle=$vrsBundle" --module=base
        if ($LASTEXITCODE -ne 0) { throw 'Could not inspect bundle metadata' }
    }
} finally {
    Pop-Location
}
~~~

Check the upload signer against Play's upload certificate, compare package and version metadata, and retain the signed bundle and SHA-256 in the release record.

### 4. Update the internal track and test the three phones

1. In Play Console, open Testing → Internal testing. Create a new release, upload the signed AAB, review preflight results, and use release notes identifying the 1.0.1 changes. Confirm the same tester list, review the release, and manually roll out only to that internal track.
2. On each tester's phone, use the same opted-in Google account, open the existing Play opt-in link or store listing, and tap Update. Confirm 1.0.1 installed from Play. Test at least one device with three-button navigation and one with gesture navigation.
3. Test cold and warm Google callbacks, browser cancellation and retry, restart after sign-in, an existing linked customer, new customer registration, an approved linked partner, a blocked partner, password and OTP fallbacks, logout, and Google disabled on the admin entry.
4. Validate a short screen, landscape, cutouts, enlarged text and display size, open and closed keyboard, offline and slow network, Back dismissal, and camera and location permission denial. In the three-button mode, check the system nav region, sign-out access, dialog actions, and the OTP fields.
5. Record the Android version, WebView version, navigation mode, font/display setting, orientation and screenshot for each result. Use emulators or additional devices to fill the Android 7, 10, 12, 13, 14, 15 and 16 gaps. Android 12+ supports the App Links commands above. On API 24–30, verify by tapping an actual HTTPS link and observing app dispatch.

[Play Internal testing procedure](https://support.google.com/googleplay/android-developer/answer/9845334)

### Optional follow-up

Add a separately reviewed step-up account-linking feature if existing password-only accounts need Google access. Collect a native QA matrix on more form factors and automate additional populated fixtures for payment, rates, inventory, and analytics.

## L. Risk register and definition of done

| # | Requirement | Status | Evidence or action |
| --- | --- | --- | --- |
| 1 | No status-bar overlap | BLOCKED | Native build passed. Verify on a device. |
| 2 | No three-button overlap | BLOCKED | Verify with the actual navigation mode. |
| 3 | Gesture navigation | BLOCKED | Verify with gesture mode. |
| 4 | Display cutouts | BLOCKED | Native inset path configured. Validate portrait and landscape on device. |
| 5 | Login with active keyboard | BLOCKED | Short browser viewport checked. IME needs a device. |
| 6 | Full booking references | PASS | Customer, partner and admin fixtures use a long exact reference. |
| 7 | Long status badge layout | PASS | Property Confirmation Pending fixture and responsive booking checks. |
| 8 | Partner sign-out reachable | PASS | Browser short-screen result. Native acceptance remains pending. |
| 9 | Responsive customer/partner/admin | PASS | Browser fixture dimensions and route coverage, subject to the matrix limits. |
| 10 | Customer functionality | NOT TESTED | Full physical booking and payment flows need staging. |
| 11 | Partner functionality | NOT TESTED | Live-like inventory, check-in, payouts and notifications need staging. |
| 12 | Admin security | PASS | Isolated authorization and customer-route tests. Populated admin workflows need staging. |
| 13 | Google sign-in or exact blocker | BLOCKED | Controlled configuration, Play certificate, association and device are outstanding. |
| 14 | OAuth role/account integrity | PASS | Mocked Android eligibility, verified claims and identity conflict cases. |
| 15 | Password and OTP | PASS | Mocked customer OTP and partner password submissions verified in browser. Deliverability and live authentication need staging. |
| 16 | Website regressions | PASS | Web build and isolated test matrix. Live payment, booking and Google require staging. |
| 17 | Permanent APK exclusion | PASS | Android-specific filtering and Gradle verification. |
| 18 | Native APK self-update prompts | PASS | Native runtime unit check and update manifest excluded. |
| 19 | Relevant frontend tests | PASS | See final counts in the verification record. |
| 20 | Signed release build | BLOCKED | Existing key path found. Signing environment absent. |
| 21 | Production data protected | PASS | No production database access or mutation. |
| 22 | No unauthorized deployment | PASS | No deployments, pushes or publication. |
| 23 | Package and signing identity | BLOCKED | Package metadata verified locally. Upload signature and Play signing identity pending owner validation. |
| 24 | Reproducible next candidate | PASS | Local debug build and signed-release commands available. Signing remains with the owner. |
| 25 | Manual tests and defects tracked | PASS | This risk register and owner matrix enumerate remaining evidence. |

High priority: signing, real-device system insets, and Play App Link verification. Medium priority: native keyboard, offline and permission behavior and populated financial/inventory QA. Low priority: existing React hook lint warnings and Gradle deprecation cleanup.

## M. Final release readiness verdict

**BLOCKED.** Complete the signing preflight, verify version code availability, and validate the candidate on the internal-test devices. Enable Google only after the exact HTTPS association and backend configuration are confirmed.

### Final local verification record

Verification commands were executed against local assets and isolated fixtures.

- Frontend Vitest passed 131 tests across 16 files, exit 0. No skipped tests. ESLint exited 0 with the same 16 pre-existing hook warnings, and TypeScript exited 0.
- Final Chromium run passed all eight tests in 44.3 seconds. Coverage includes 42 narrow staff routes plus the partner and admin booking routes, 13 browser customer routes, and the separate login, role, and booking-reference checks. Earlier runs exposed incomplete mock response shapes and development-server reloads during native sync. The final run used the compiled web build and endpoint-specific fixtures. To reproduce, run npm.cmd run build, start npm.cmd run preview -- --host 127.0.0.1 --port 8083 --strictPort, and set PLAYWRIGHT_BASE_URL to http://127.0.0.1:8083 in the test shell.
- Website and Android frontend builds exited 0 with neither of the two baseline CSS syntax warnings. Capacitor sync exited 0.
- The Gradle asset guard rejected an injected uppercase .APK in the generated assets with the expected diagnostic and exit 1. The temporary test file was removed and both Android asset directories scanned clean. The original and generated website APK both have SHA-256 EDF03ADD0DDD120EB7BCC1234808A379075BA6E7E0E3EBF0BFAE77B6CF81C903.
- Gradle package tasks and bundletool 1.18.1 validation exited 0. The debug APK and AAB contain 609 and 615 archive entries respectively, with zero embedded APKs and zero website update manifests. The debug AAB SHA-256 is 14D1604D4ABCDA32017923FA4A5A2EB3F376421494B6176AAF431981175392F1. Bundletool verified package com.vrindavansarthi.app, version code 2, version name 1.0.1, and SDK metadata 24/36/36.
- An earlier combined Gradle command let manifest inspection read the debug AAB while Gradle was signing it. Rebuilding first and validating second passed. The release signing preflight exited 1 with the expected missing-environment diagnostic.

### Digital Asset Links configuration · 8 December 2026

- Created `frontend/public/.well-known/assetlinks.json` with the owner-supplied statement and candidates. JSON syntax, package, relation, uniqueness, and all three uppercase colon-separated SHA-256 formats passed. The entries also exclude the previously documented upload fingerprint and the signer extracted from the existing debug APK. Play's current, previous, and post-quantum assignments still need owner confirmation.
- `frontend/vercel.json` now redirects ordinary apex requests to www with HTTP 308. The Android callback and the reserved `/.well-known` namespace are excluded. The association is served as a static file and the SPA fallback skips the reserved namespace. The existing API and upload proxies, callback headers, and normal SPA route handling are preserved. Vercel's routing compiler 6.6.1 accepted the configuration and the compiled patterns passed host and path checks. [Vercel routing config](https://vercel.com/docs/project-configuration/vercel-json) · [Vercel well-known path guidance](https://vercel.com/docs/domains/troubleshooting#rewriting-or-redirecting-well-known)
- `npm.cmd run build` exited 0. `frontend/dist/.well-known/assetlinks.json` and `frontend/dist/auth/android/callback.html` match the public source files byte for byte. Loopback Vite preview returned HTTP 200 application/json for the association and HTTP 200 text/html for the exact callback. Both returned the expected body without a redirect or authentication challenge. `/hotels` still returned the SPA shell.
- XML and Gradle checks confirmed `com.vrindavansarthi.app`, exported `.MainActivity`, `android:autoVerify="true"`, VIEW, DEFAULT, BROWSABLE and exactly `https://vrindavansarthi.in/auth/android/callback.html`. The Android manifest and OAuth implementation were unchanged in this follow-up.

| Read-only live HTTPS probe | Observed response |
| --- | --- |
| `https://vrindavansarthi.in/.well-known/assetlinks.json` | Vercel HTTP 308 to the same path on www |
| `https://vrindavansarthi.in/auth/android/callback.html` | HTTP 308 to the same path on www |
| `https://www.vrindavansarthi.in/.well-known/assetlinks.json` | HTTP 200 text/html |

The local build and config are ready for owner review. Live verification remains blocked until the owner confirms the certificates, deploys the website artifact, and changes apex routing so requests reach this deployment. The repository rule preserves canonical www redirects for ordinary routes after the blanket redirect is removed. Check Vercel Project Settings → Domains for the apex domain's redirect setting and confirm both exact URLs with fresh, unauthenticated requests. Once the domain serves the expected responses, proceed with the App Links and OAuth verification steps in section K. This follow-up made no deployment, environment, signing, database, verification-flag or AAB changes.

~~~powershell
curl.exe --silent --show-error --include 'https://vrindavansarthi.in/.well-known/assetlinks.json'
curl.exe --silent --show-error --include 'https://vrindavansarthi.in/auth/android/callback.html'
curl.exe --silent --show-error --head 'https://vrindavansarthi.in/hotels'
~~~

## P. Final security correction and deployment preflight

Audit date 2026-12-08. This section gives the current security design and release gates.

### Native logout and restoration

The previous Zustand storage adapter swallowed deletion errors in its serialization queue. A rejected Keystore deletion could leave the old encrypted session readable, and legacy migration could import a surviving WebView record. The Android plugin also uses asynchronous SharedPreferences writes for its encrypted payload.

- Android now uses explicit sign-in, restoration and logout operations. The website keeps its existing Zustand persistence and OAuth flow.
- On native sign-out, the store clears the token, user and loading state immediately and advances the authentication revision. A native bridge commits a fresh restore generation synchronously. Credential deletion independently removes the Keystore entries for the session and pending browser transaction. A successful marker write disqualifies old encrypted records even if deletion fails. Confirmed Keystore removal covers a marker write failure.
- A fresh sign-in encrypts its session against a new generation and activates the matching marker only while the operation is current. Activation checks the expected revocation marker in native code. Only the marker is written to the new app-private preferences. Hydration restores a record only when its marker is active and its generation matches. Session profile refreshes cannot activate a marker. Late responses, hydration and writes cannot adopt a superseded session after a confirmed logout.
- Legacy WebView entries are cleared when accessible and are never used to hydrate. Earlier unmarked encrypted sessions are also rejected. An upgrade from 1.0 or from the earlier 1.0.1 storage layout requires one fresh sign-in because the old formats cannot distinguish valid sessions from credentials left behind by a failed logout. Pending Android OAuth state is encrypted and scoped to the same marker. The local Android OAuth build gate stays off.
- A deletion failure with a confirmed marker produces an explicit cleanup warning. If both the durable marker write and credential removal fail, the app clears memory and reports that sign-out after restart is unconfirmed. A device failure or process termination before either invalidation operation completes can leave the previous durable state intact. After an unconfirmed sign-out, clear the app's storage from Android settings before reopening it.
- The backend checks stateless JWT signatures, expiry and current user state. The audited source has no per-session revocation endpoint or token denylist. Local sign-out does not invalidate a bearer token held elsewhere. Account suspension and deletion are separate server authorization controls.

### Render Android OAuth gate

Unauthenticated GETs on the public Render origin returned HTTP 200 with MongoDB ready, then HTTP 400 `invalid_oauth_request` on V2 start with no parameters, with `?client=web`, and with `?client=android`. These probes omitted PKCE and transaction IDs. They exited before creating an OAuth transaction. Public responses supplied no Git SHA.

The gate order and the Android callback lookup match in the candidate, HEAD `13b1b20`, and the commit that introduced the route `09749143ad268927b48e171c4c4783c4bce4060c`. The route checks the V2 configuration and then the Android callback before validating PKCE and transaction parameters. A missing or malformed Android callback returns HTTP 503 `android_oauth_unavailable` when base V2 is configured. Only `GOOGLE_OAUTH_ANDROID_CALLBACK_URL` supplies this callback. Startup loads `backend/.env` with dotenv's default behavior, which can supply a missing process value from that file. The legacy redirect variable, web callback and frontend verification flag have no Android callback fallback. For a deployed revision with this gate, the live 400 strongly indicates a valid effective Android callback. A different deployed tree or service could have a different order. Service configuration, attached groups and the deployed SHA require owner confirmation.

1. In Render open the Web Service whose public URL is `vrindavan-sarthi-gla3.onrender.com`. In **Deploys**, record the successful deploy serving traffic and copy its Git SHA. Record the linked repo, branch, root directory and start command in **Settings**. Compare the SHA with `git show <deployed-sha>:backend/routes/googleOAuthV2.routes.js`, or view that file at the SHA in the repository provider.
2. Open **Environment**. Check `GOOGLE_OAUTH_ANDROID_CALLBACK_URL` in the service variables and in every linked environment group. A service-level entry wins over groups. Also check whether the deployed filesystem includes `backend/.env`, or whether a custom start script loads other configuration. A saved change takes effect only when the corresponding deploy uses it. Distinguish the active deploy from saved settings and record the deploy timestamp. [Render environment precedence](https://render.com/docs/configure-environment-variables) · [Render deploys](https://render.com/docs/deploys)
3. Preserve existing Google credentials, legacy values, and both V2 web settings. The provider callback is `https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/callback`. The browser callback is `https://www.vrindavansarthi.in/auth/google/callback`. After a separately authorized correction, leave the effective Android callback unset and verify Render readiness, web HTTP 400 `invalid_oauth_request`, and Android HTTP 503 `android_oauth_unavailable`. If the exact deployed tree and absent effective value still yield 400, inspect that service's command, deploy logs and route wiring before releasing.

If the owner has a Render shell for the active deploy, run this from the deployed `backend` directory to reproduce the default startup environment lookup and report only non-secret state. Compare the SHA with the active Deploys entry. A custom start script may apply additional configuration.

~~~bash
node <<'NODE'
const key = 'GOOGLE_OAUTH_ANDROID_CALLBACK_URL';
const inherited = Object.hasOwn(process.env, key);
const dotenvFile = require('dotenv').config({ path: '.env' });
const { readGoogleOAuthV2Config } = require('./routes/googleOAuthV2.routes');
const config = readGoogleOAuthV2Config(process.env);
console.log({
  gitSha: process.env.RENDER_GIT_COMMIT || 'unavailable',
  androidCallbackInherited: inherited,
  androidCallbackInDotenvFile: Object.hasOwn(dotenvFile.parsed || {}, key),
  androidCallbackEffectiveNonempty: Boolean(process.env[key]),
  webV2Configured: Boolean(config),
  androidCallbackAccepted: Boolean(config?.androidCallbackUrl),
  adminSeedEnabled: (process.env.SEED_ADMIN || '').trim() === 'true',
});
NODE
~~~

~~~powershell
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/readiness'
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/start'
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/start?client=android'
~~~

### Database restart preflight

The candidate introduces no new database model, index declaration or migration. The live web start passed through the gate that checks the existing OAuth indexes. This gives no coverage of other collections, indexes, seed records or Render-specific commands.

- The API loads models and connects Mongoose with its default automatic collection and index creation. `ensureIndexesOnce()` also attempts the 25-model index list, the User Google subject index and OAuthTransaction indexes. These paths can create missing collections and indexes and can put load on MongoDB. The OAuth TTL index can expire old transaction documents as part of its established behavior. There is no automatic index drop or migration in the reviewed API startup.
- `SEED_ADMIN` activates only when its trimmed effective value equals `true`. With the required credentials, the seed can create an admin, update or promote a matched user, migrate an existing admin's identity, reset its password if configured, and create or update the Settings document. Keep the effective seed off for the release.
- The tours seed checks for each default name with `partnerSubmitted: false` and inserts an active, approved record when missing. It can run with the admin seed off. Concurrent instances can both insert a missing tour because the check and insert are separate. The public `GET /api/settings` can also create a default Settings record when none exists, so use `/api/readiness` for the Render health check and verify the Settings document exists before traffic resumes.
- Separately inspect any Render pre-deploy/start command, background worker and cron service. The worker can start queue consumers and recurring jobs that process bookings, payment/webhook operations and notifications. Keep the worker and scheduler outside this API-only rollout. A custom platform command could introduce activity beyond the repository's default API startup.

From a local checkout of the exact candidate, run the following inside `backend` to enumerate the schema inventory without a DB connection.

~~~powershell
@'
const fs = require('node:fs');
const mongoose = require('mongoose');
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);
for (const file of fs.readdirSync('./models').filter(name => name.endsWith('.js'))) {
  require('./models/' + file);
}
for (const model of Object.values(mongoose.models)) {
  console.log(JSON.stringify({
    collection: model.collection.name,
    indexes: model.schema.indexes(),
  }));
}
'@ | node
~~~

The owner or DBA can run these commands from a separately authorized, read-only `mongosh` connection already scoped to the production application database. Match collection names, ordered keys, and relevant index options against the local inventory and the explicit startup hooks. Treat permissions errors and unverified entries as blockers. [MongoDB collection metadata](https://www.mongodb.com/docs/manual/reference/method/db.getcollectioninfos/) · [MongoDB index metadata](https://www.mongodb.com/docs/manual/reference/method/db.collection.getindexes/)

~~~javascript
db.getCollectionNames().sort()
db.getCollectionInfos()
  .filter(collection => collection.type === 'collection')
  .map(collection => ({
    collection: collection.name,
    indexes: db.getCollection(collection.name).getIndexes(),
  }))
db.users.getIndexes()
db.oauthtransactions.getIndexes()
[
  'Govardhan Darshan',
  'Mathura - Vrindavan Darshan',
  'Gokul - Mahavan Tour',
  'Barsana - Nandgaon Tour',
  'Braj 84 Kos Yatra',
].map(name => ({ name, matching: db.tours.countDocuments({ name, partnerSubmitted: false }) }))
db.settings.countDocuments({})
~~~

Confirm `users.googleId` is named `google_subject_unique`, unique and sparse. Confirm OAuth transaction indexes `stateHash` unique, `handoffCodeHash` unique sparse, ordered `{client: 1, clientTransactionId: 1}` unique with `clientTransactionId: {$type: 'string'}`, and `cleanupAt` with `expireAfterSeconds: 0`. Missing indexes, missing tour/default data or unknown seed configuration keep the restart blocked. The smallest startup correction if writes must be excluded is to set production Mongoose `autoIndex: false` and `autoCreate: false`, skip the explicit API and worker index bootstrap in production, and make tour seeding opt-in with production off. Keep admin seeding off and preserve the OAuth index readiness gate. Handle any necessary provisioning as a separate approved operation.

### Final regression evidence

| Check | Result |
| --- | --- |
| Android auth unit tests | 19 passed using test doubles for the native bridge, Keystore storage and API. Coverage includes restart, failed deletion, failed marker write, combined failure, legacy cleanup, stale encryption and activation, concurrent sign-in/logout and refresh, and OAuth role boundaries. |
| Full frontend unit suite | 146 passed. Includes the 19 Android auth tests and existing OAuth, website auth, and camera regressions. |
| Backend authorization, OAuth, index-gate and booking regressions | 91 passed. The selected tests ran with database and Redis connection variables removed, using mocks and loopback Express. The source inventory loaded 39 model definitions with Mongoose disconnected. |
| TypeScript and lint | TypeScript passed. ESLint completed with zero errors and 16 existing hook warnings. |
| Website production build and browser regression | Build passed. Eight responsive Playwright tests passed against local production preview with mocked network routes. Association JSON and Android callback HTML returned unauthenticated HTTP 200 with their expected content types and exact source bytes. Vercel compiled routing checks passed. The existing website APK matched source. |
| Public website probes | The apex association and Android callback both returned 308 to `www`. The `www` web OAuth callback returned HTTP 200. |
| Android preparation and debug APK | Preparation, Capacitor sync and offline Gradle `:app:assembleDebug` passed. The APK contains the native bridge and Android-mode assets without a bundled distribution APK. Android OAuth verification was explicitly false for the build and the default local configuration also resolved to disabled. |
| Android instrumentation and devices | The test APK build could not resolve AndroidX Test JUnit 1.3.0 and Espresso 3.7.0 from the offline cache. No ADB device or configured emulator was available. |
| Commit preflight | 53 working-tree paths reviewed. The staged diff is empty and the candidate scan found no matching credentials, environment files, signing keys, binaries or generated outputs. |

### Commit allowlist and release order

The source allowlist covers 52 paths, including deletion of `ExampleInstrumentedTest.java`. Add `frontend/public/.well-known/assetlinks.json` as the 53th path once the owner confirms which current, previous and post-quantum Play app-signing certificates sign builds delivered to supported devices. The baseline website APK stays outside the commit. The proposed commit message is `fix(release): secure Android session restoration and prepare App Links`.

~~~text
backend/routes/googleOAuthV2.routes.js
backend/tests/google-oauth-v2.test.js
docs/ANDROID_RELEASE_1_0_1_STABILIZATION_REPORT.md
frontend/.gitignore
frontend/android/app/build.gradle
frontend/android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java
frontend/android/app/src/androidTest/java/com/vrindavansarthi/app/WindowInsetsTest.java
frontend/android/app/src/main/AndroidManifest.xml
frontend/android/app/src/main/java/com/vrindavansarthi/app/AuthSessionPlugin.java
frontend/android/app/src/main/java/com/vrindavansarthi/app/MainActivity.java
frontend/android/app/src/main/res/values/styles.xml
frontend/capacitor.config.ts
frontend/eslint.config.js
frontend/public/auth/android/callback.html
frontend/src/components/AndroidApkDownloadPrompt.test.tsx
frontend/src/components/AndroidApkDownloadPrompt.tsx
frontend/src/components/AndroidOAuthV2Handler.test.tsx
frontend/src/components/AndroidOAuthV2Handler.tsx
frontend/src/components/layout/Navbar.tsx
frontend/src/components/shared/BookingReference.tsx
frontend/src/components/shared/PasswordInput.tsx
frontend/src/components/ui/alert-dialog.tsx
frontend/src/components/ui/dialog.tsx
frontend/src/hooks/useNavigationDismiss.ts
frontend/src/index.css
frontend/src/lib/androidAuthStorage.test.ts
frontend/src/lib/androidAuthStorage.ts
frontend/src/lib/androidOAuthV2.test.ts
frontend/src/lib/androidOAuthV2.ts
frontend/src/lib/api.ts
frontend/src/lib/apiError.ts
frontend/src/lib/oauth.ts
frontend/src/main.tsx
frontend/src/pages/DeleteAccount.test.tsx
frontend/src/pages/ForgotPassword.tsx
frontend/src/pages/Login.tsx
frontend/src/pages/Register.tsx
frontend/src/pages/ResetPassword.tsx
frontend/src/pages/admin/AdminLayout.tsx
frontend/src/pages/admin/AdminLogin.tsx
frontend/src/pages/admin/ManageBookings.tsx
frontend/src/pages/partner/PartnerBookings.tsx
frontend/src/pages/partner/PartnerInventory.tsx
frontend/src/pages/partner/PartnerLayout.tsx
frontend/src/pages/user/BookingConfirmation.tsx
frontend/src/pages/user/BookingDetail.tsx
frontend/src/pages/user/MyBookings.tsx
frontend/src/pages/user/Profile.tsx
frontend/src/store/authStore.ts
frontend/tests/android-release-responsive.spec.ts
frontend/vercel.json
frontend/vite.config.ts
~~~

1. Record prior deployment IDs and the Vercel apex setting. Finish the Render environment and database preflight and confirm the Play certificate assignments. Coordinate auto-deploy settings before any future push. Stage only the allowlist after approvals and rerun the staged diff and credential/artifact scan.
2. Deploy the released backend revision under separate authorization. Check readiness, MongoDB, the web invalid request, and the Android-disabled response before promoting the site. An OAuth index readiness error pauses release for read-only review.
3. Promote the verified website artifact and point the apex directly to it. Leave routine apex paths redirecting to `www` through the repository rule. Confirm direct unauthenticated HTTPS 200 JSON and HTML for the exact App Links files and test the `www` web OAuth callback. The current live blanket redirect must be removed at project-domain level for the two exceptions to work. [Vercel domain guidance](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)
4. On an Android device, validate upgrade sign-in, normal sign-in/restart, sign-out/force-stop/relaunch, and customer, partner and admin boundaries using approved test accounts or an isolated environment. Complete the existing Play version and signing checks. Confirm actual App Links dispatch on the Play-signed 1.0.1 package with OAuth disabled before considering a separate activation. [Android App Links verification](https://developer.android.com/training/app-links/verify-applinks)
5. Roll back Render to the recorded healthy V2-compatible deploy if required and reconcile saved environment settings and groups before resuming auto-deploy. Apply the same startup preflight to a rollback restart. For the site, use Vercel Instant Rollback and restore the recorded apex project-domain setting separately. Keep database data and indexes in place. [Render rollback](https://render.com/docs/rollbacks) · [Vercel rollback](https://vercel.com/docs/instant-rollback)

| Release target | Current verdict | Gate |
| --- | --- | --- |
| Render | BLOCKED | Confirm the active deploy and effective disabled Android gate. Confirm startup inventory, seed state and platform commands before a restart. |
| Vercel | BLOCKED | Confirm the Play signing fingerprints and coordinate apex domain cutover. |
| Android internal testing | BLOCKED | Device acceptance, Play version and signing checks, and a separately authorized signed internal build remain pending. Keep Google OAuth disabled. |

## Q. Android 1.0.1 Internal Testing handover

The previously tested candidate uses `com.vrindavansarthi.app`, version name `1.0.1`, and version code `2`. It preserves native edge-to-edge window handling, three-button navigation insets, the responsive role panels and booking layout, encrypted session restoration and logout, and the two APK asset exclusion checks. Both signing modes use `https://vrindavan-sarthi-gla3.onrender.com/api`. Follow section R for the order of the App Links proof and final Google-enabled build.

| Check | Result |
| --- | --- |
| Android preparation and debug package | Android build and Capacitor sync passed. Gradle asset guards and `:app:assembleDebug` passed. The APK reports the expected package and version, contains the native logout bridge and Android-mode web assets, and contains no bundled APK or website update manifest. |
| Local regressions | 40 targeted frontend tests passed, including 19 native session tests. Eight Playwright tests passed against the Android-mode production assets. A separate browser smoke using the Android runtime marker observed Google Sign-In disabled, the existing API origin, and the viewport configured for native insets. |
| Compatibility with supplied baseline `13b1b20` | The tracked backend outside the disabled OAuth V2 flow matches that revision. Twenty backend security tests passed. A live read-only smoke confirmed readiness HTTP 200, unauthenticated session lookup HTTP 401, and CORS preflights HTTP 204 for login, OTP verification, and bookings with origin `https://localhost`. The public response does not identify a deploy SHA. The browser tests used fixtures for sign-in and booking screens. |
| Signed upload | The existing upload keystore path is available. Version code availability and the Play upload certificate require owner confirmation. The signed 1.0.1 AAB has not been generated. No physical device was connected for local testing. |

### Confirm the Play version and upload identity

1. In Play Console, select the app with package `com.vrindavansarthi.app`. Open **App bundle explorer** and check all uploaded versions. Enter the confirmed unused version code that matches Gradle. For the Google-enabled build after a pilot, use the next unused code above the pilot. [Play version inspection](https://support.google.com/googleplay/android-developer/answer/9844279)
2. In **App signing**, copy the **Upload key certificate SHA-256**. Use the existing keystore and alias below. The commands compare the local alias and signed artifact to that upload certificate. [Play App Signing](https://developer.android.com/studio/publish/app-signing)
3. Run in a local PowerShell session with Node, JDK 21, the Android SDK, and the cached Gradle 9.5.1 and Android Gradle Plugin artifacts. Password entry is masked. The process variables are restored at the end. The Gradle Android plugin supplies the cached bundletool classpath. [Bundletool](https://developer.android.com/tools/bundletool)

### Generate and verify the signed AAB

~~~powershell
& {
    $ErrorActionPreference = 'Stop'
    $vrsFrontend = 'F:\vrindavan-sarthi\frontend'
    $vrsAndroid = Join-Path $vrsFrontend 'android'
    $vrsUploadKey = 'F:\VRS-Secure-Keys\vrindavan-sarthi-release.jks'
    $vrsAlias = 'vrindavan-sarthi'
    $vrsBundle = Join-Path $vrsAndroid 'app\build\outputs\bundle\release\app-release.aab'
    $vrsPurpose = Read-Host 'Type dispatch-proof or google-enabled'
    if ($vrsPurpose -cnotin @('dispatch-proof', 'google-enabled')) {
        throw 'Choose a signing mode.'
    }
    $vrsVerifiedFlag = 'false'
    if ($vrsPurpose -ceq 'google-enabled') {
        if ((Read-Host 'Type APP-LINKS-VERIFIED after public HTTPS checks and Play-installed dispatch pass') -cne 'APP-LINKS-VERIFIED') {
            throw 'Public association and Play-installed dispatch verification are required.'
        }
        $vrsVerifiedFlag = 'true'
    }
    $vrsVersionCode = 0
    $vrsConfirmedCode = Read-Host 'Enter the confirmed unused Play version code from build.gradle'
    if (![int]::TryParse($vrsConfirmedCode, [ref]$vrsVersionCode) -or $vrsVersionCode -lt 2 -or $vrsVersionCode -gt 2100000000) {
        throw 'A valid unused Play version code is required.'
    }
    $vrsGradleSource = Get-Content -LiteralPath (Join-Path $vrsAndroid 'app\build.gradle') -Raw
    $vrsConfiguredCode = [regex]::Match($vrsGradleSource, '(?m)^\s*versionCode\s+(\d+)\s*$').Groups[1].Value
    if ($vrsConfiguredCode -ne [string]$vrsVersionCode) { throw 'Set the confirmed version code in build.gradle before preparing.' }

    $vrsGradleHome = if ($env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME } else { Join-Path $env:USERPROFILE '.gradle' }
    $vrsGradle = Get-ChildItem -LiteralPath (Join-Path $vrsGradleHome 'wrapper\dists\gradle-9.5.1-bin') -Filter 'gradle.bat' -Recurse |
        Select-Object -First 1 -ExpandProperty FullName
    if (!$vrsGradle) { throw 'The cached Gradle 9.5.1 distribution is unavailable.' }
    if (!(Test-Path -LiteralPath $vrsUploadKey -PathType Leaf)) { throw 'The existing upload keystore is unavailable.' }

    $vrsPlayUploadSha = (Read-Host 'Paste SHA-256 from Play App signing under Upload key certificate') -replace '[:\s]', ''
    if ($vrsPlayUploadSha -notmatch '^[0-9a-fA-F]{64}$') { throw 'Enter the 32-byte upload certificate SHA-256.' }

    function Get-VrsCertFingerprint([object[]] $Lines) {
        foreach ($vrsLine in $Lines) {
            if ([string]$vrsLine -match '^\s*SHA256:\s*((?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})\s*$') {
                return ($Matches[1] -replace ':', '').ToUpperInvariant()
            }
        }
        throw 'A signing certificate SHA-256 was not found.'
    }

    $vrsEnvNames = @('VITE_API_BASE_URL', 'VITE_ANDROID_OAUTH_CALLBACK_URL', 'VITE_ANDROID_OAUTH_APP_LINK_VERIFIED',
        'VRS_UPLOAD_STORE_FILE', 'VRS_UPLOAD_STORE_PASSWORD', 'VRS_UPLOAD_KEY_ALIAS', 'VRS_UPLOAD_KEY_PASSWORD')
    $vrsSavedEnv = @{}
    foreach ($vrsName in $vrsEnvNames) {
        $vrsSavedEnv[$vrsName] = [Environment]::GetEnvironmentVariable($vrsName, 'Process')
    }

    $vrsBundletoolInit = Join-Path $env:TEMP ('vrs-bundletool-' + [Guid]::NewGuid().ToString('N') + '.gradle')
    $vrsStoreSecret = $null
    $vrsKeySecret = $null
    Push-Location -LiteralPath $vrsFrontend
    try {
        $env:VITE_API_BASE_URL = 'https://vrindavan-sarthi-gla3.onrender.com/api'
        $env:VITE_ANDROID_OAUTH_CALLBACK_URL = 'https://vrindavansarthi.in/auth/android/callback.html'
        $env:VITE_ANDROID_OAUTH_APP_LINK_VERIFIED = $vrsVerifiedFlag
        npm.cmd run android:prepare
        if ($LASTEXITCODE -ne 0) { throw 'Android preparation failed.' }

        $vrsStoreSecret = Read-Host 'Existing upload keystore password' -AsSecureString
        $vrsKeySecret = Read-Host 'Existing upload key password' -AsSecureString
        $env:VRS_UPLOAD_STORE_FILE = $vrsUploadKey
        $env:VRS_UPLOAD_KEY_ALIAS = $vrsAlias
        $env:VRS_UPLOAD_STORE_PASSWORD = [System.Net.NetworkCredential]::new('', $vrsStoreSecret).Password
        $env:VRS_UPLOAD_KEY_PASSWORD = [System.Net.NetworkCredential]::new('', $vrsKeySecret).Password
        try {
            $vrsKeystoreCert = & keytool.exe '-J-Duser.language=en' -list -v -keystore $vrsUploadKey -alias $vrsAlias '-storepass:env' VRS_UPLOAD_STORE_PASSWORD 2>$null
            if ($LASTEXITCODE -ne 0) { throw 'Could not read the existing upload alias.' }
            if ((Get-VrsCertFingerprint $vrsKeystoreCert) -ne $vrsPlayUploadSha) {
                throw 'The existing upload alias does not match the Play upload certificate.'
            }

            Set-Location -LiteralPath $vrsAndroid
            & $vrsGradle --offline --no-daemon --console=plain :app:verifyAndroidProductionApiAssets :app:verifyAndroidPackagedAssets :app:verifyAndroidReleaseSigning :app:bundleRelease
            if ($LASTEXITCODE -ne 0) { throw 'Release signing or bundle generation failed.' }
        } finally {
            foreach ($vrsName in $vrsEnvNames | Where-Object { $_ -like 'VRS_UPLOAD_*' }) {
                [Environment]::SetEnvironmentVariable($vrsName, $vrsSavedEnv[$vrsName], 'Process')
            }
        }

        $vrsSignature = & jarsigner.exe '-J-Duser.language=en' -verify $vrsBundle 2>$null
        if ($LASTEXITCODE -ne 0 -or !($vrsSignature -match '^\s*jar verified\.') -or
            ($vrsSignature -match 'unsigned entries|jar is unsigned')) {
            throw 'The AAB signature could not be verified.'
        }
        $vrsBundleCert = & keytool.exe '-J-Duser.language=en' -printcert -jarfile $vrsBundle 2>$null
        if ($LASTEXITCODE -ne 0 -or (Get-VrsCertFingerprint $vrsBundleCert) -ne $vrsPlayUploadSha) {
            throw 'The AAB signer does not match the Play upload certificate.'
        }

        @'
gradle.projectsEvaluated {
    def root = gradle.rootProject
    def bundle = root.file(root.property('vrsValidationBundle'))
    root.tasks.register('vrsValidateInternalBundle', JavaExec) {
        classpath = root.buildscript.configurations.classpath
        mainClass = 'com.android.tools.build.bundletool.BundleToolMain'
        args = ['validate', '--bundle=' + bundle]
    }
    root.tasks.register('vrsDumpInternalManifest', JavaExec) {
        classpath = root.buildscript.configurations.classpath
        mainClass = 'com.android.tools.build.bundletool.BundleToolMain'
        args = ['dump', 'manifest', '--bundle=' + bundle, '--module=base']
    }
}
'@ | Set-Content -LiteralPath $vrsBundletoolInit -Encoding ASCII
        & $vrsGradle --offline --no-daemon --console=plain -q -I $vrsBundletoolInit "-PvrsValidationBundle=$vrsBundle" vrsValidateInternalBundle
        if ($LASTEXITCODE -ne 0) { throw 'Bundletool rejected the AAB.' }
        $vrsManifestOutput = & $vrsGradle --offline --no-daemon --console=plain -q -I $vrsBundletoolInit "-PvrsValidationBundle=$vrsBundle" vrsDumpInternalManifest
        if ($LASTEXITCODE -ne 0) { throw 'Bundletool could not inspect the AAB manifest.' }
        $vrsManifestText = [regex]::Match(($vrsManifestOutput -join [Environment]::NewLine), '(?s)<manifest\b.*?</manifest>').Value
        if (!$vrsManifestText) { throw 'The AAB manifest was missing.' }
        [xml]$vrsManifest = $vrsManifestText
        $vrsNs = 'http://schemas.android.com/apk/res/android'
        if ($vrsManifest.manifest.package -cne 'com.vrindavansarthi.app' -or
            $vrsManifest.manifest.GetAttribute('versionCode', $vrsNs) -ne [string]$vrsVersionCode -or
            $vrsManifest.manifest.GetAttribute('versionName', $vrsNs) -cne '1.0.1' -or
            $vrsManifest.manifest.application.GetAttribute('debuggable', $vrsNs) -eq 'true') {
            throw 'The AAB has unexpected package, version, or debug metadata.'
        }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $vrsWebDir = Join-Path $vrsFrontend 'dist-android'
        $vrsAssets = @('index.html', 'vrs-android-build-mode.txt') +
            @(Get-ChildItem -LiteralPath (Join-Path $vrsWebDir 'assets') -Filter '*.js' -File | ForEach-Object { 'assets/' + $_.Name })
        $vrsArchive = [System.IO.Compression.ZipFile]::OpenRead($vrsBundle)
        try {
            if ($vrsArchive.Entries.FullName -match '(?i)\.apk$|(^|/)android-app-update\.json$') {
                throw 'The AAB contains a distribution APK or website update manifest.'
            }
            foreach ($vrsRelativeAsset in $vrsAssets) {
                $vrsEntry = $vrsArchive.GetEntry('base/assets/public/' + $vrsRelativeAsset)
                if (!$vrsEntry) { throw 'The AAB is missing an expected Android web asset.' }
                $vrsStream = $vrsEntry.Open()
                try {
                    $vrsExpected = (Get-FileHash -LiteralPath (Join-Path $vrsWebDir $vrsRelativeAsset) -Algorithm SHA256).Hash
                    $vrsActual = (Get-FileHash -InputStream $vrsStream -Algorithm SHA256).Hash
                    if ($vrsExpected -ne $vrsActual) { throw 'The AAB contains stale Android web assets.' }
                } finally { $vrsStream.Dispose() }
            }
        } finally { $vrsArchive.Dispose() }

        Get-FileHash -LiteralPath $vrsBundle -Algorithm SHA256
        "Validated Internal Testing AAB for com.vrindavansarthi.app 1.0.1 ($vrsVersionCode) in $vrsPurpose mode."
    } finally {
        Pop-Location
        if ($vrsStoreSecret) { $vrsStoreSecret.Dispose() }
        if ($vrsKeySecret) { $vrsKeySecret.Dispose() }
        foreach ($vrsName in $vrsEnvNames) {
            [Environment]::SetEnvironmentVariable($vrsName, $vrsSavedEnv[$vrsName], 'Process')
        }
        if (Test-Path -LiteralPath $vrsBundletoolInit) { Remove-Item -LiteralPath $vrsBundletoolInit }
    }
}
~~~

The output is `F:\vrindavan-sarthi\frontend\android\app\build\outputs\bundle\release\app-release.aab`. Use the file only after the commands print the expected mode, 1.0.1 version code, and SHA-256. The earlier local bundle at that path is version 1.0.

### Dispatch-only pilot

In Play Console, use **Test and release → Testing → Internal testing → Create new release**, select the intended testers, and upload the validated AAB to that track. Use the test-track opt-in link for installation. [Play Internal Testing](https://support.google.com/googleplay/android-developer/answer/9845334)

For the dispatch-proof pilot, confirm Google Sign-In stays off while the exact HTTPS callback opens the Play-installed app. Section R describes the Google-enabled rollout and device acceptance.

## R. Google-enabled 1.0.1 Internal Testing

The current launch checks use one Vercel promotion, one Render deployment, and a Play dispatch proof if the available Play-installed build lacks the HTTPS manifest filter. The release includes the existing Android UI, responsive panels, booking status and reference layout, native logout and APK exclusion. The only new backend change is the optional API startup guard. The Google route changes already in the candidate add Android provider-side PKCE and customer/approved-partner eligibility checks at the callback and exchange. The minimum website change is the existing two public files and the path-aware apex routing in `frontend/vercel.json`. The website APK, regular auth routes and admin authentication remain intact.

Latest public probes show Render readiness HTTP 200 with MongoDB ready, web V2 start HTTP 400 `invalid_oauth_request`, Android V2 start HTTP 503 `android_oauth_unavailable`, and the existing `www` website callback HTTP 200. Both apex App Links URLs still return HTTP 308 to `www`.

The scoped local run passed 29 backend and 70 frontend tests. The release allowlist scan found no matching credentials or generated binaries. The signing commands stop before a build when Play-installed dispatch proof is unconfirmed.

### 1. Verify Play identities and commit the approved paths

In Play Console → **App signing** for `com.vrindavansarthi.app`, compare the three candidate SHA-256 values in `frontend/public/.well-known/assetlinks.json` with the Play app-signing certificate records. Record which current, previous or post-quantum certificates actually sign packages delivered to the tester devices and retain those values. Check any rotated certificate assignments against the device groups that receive them. Use the separate **Upload key certificate SHA-256** in the signing script. The local file contains three syntactically valid candidate fingerprints; their Play identities require owner confirmation. [Android App Links signing fingerprints](https://developer.android.com/training/app-links/configure-assetlinks)

After confirming the association entries and obtaining owner approval for the source change, run the explicit 55-path allowlist below. It includes the old sample instrumentation test deletion. The startup-preflight files, existing website APK, environment files, signing material and build outputs stay outside this commit. The local branch allows the owner to control deployment timing.

~~~powershell
Set-Location -LiteralPath 'F:\vrindavan-sarthi'
$vrsReleaseFiles = @'
backend/routes/googleOAuthV2.routes.js
backend/server.js
backend/tests/google-oauth-v2.test.js
backend/tests/phase8-production-hardening.test.js
docs/ANDROID_RELEASE_1_0_1_STABILIZATION_REPORT.md
frontend/.gitignore
frontend/android/app/build.gradle
frontend/android/app/src/androidTest/java/com/getcapacitor/myapp/ExampleInstrumentedTest.java
frontend/android/app/src/androidTest/java/com/vrindavansarthi/app/WindowInsetsTest.java
frontend/android/app/src/main/AndroidManifest.xml
frontend/android/app/src/main/java/com/vrindavansarthi/app/AuthSessionPlugin.java
frontend/android/app/src/main/java/com/vrindavansarthi/app/MainActivity.java
frontend/android/app/src/main/res/values/styles.xml
frontend/capacitor.config.ts
frontend/eslint.config.js
frontend/public/.well-known/assetlinks.json
frontend/public/auth/android/callback.html
frontend/src/components/AndroidApkDownloadPrompt.test.tsx
frontend/src/components/AndroidApkDownloadPrompt.tsx
frontend/src/components/AndroidOAuthV2Handler.test.tsx
frontend/src/components/AndroidOAuthV2Handler.tsx
frontend/src/components/layout/Navbar.tsx
frontend/src/components/shared/BookingReference.tsx
frontend/src/components/shared/PasswordInput.tsx
frontend/src/components/ui/alert-dialog.tsx
frontend/src/components/ui/dialog.tsx
frontend/src/hooks/useNavigationDismiss.ts
frontend/src/index.css
frontend/src/lib/androidAuthStorage.test.ts
frontend/src/lib/androidAuthStorage.ts
frontend/src/lib/androidOAuthV2.test.ts
frontend/src/lib/androidOAuthV2.ts
frontend/src/lib/api.ts
frontend/src/lib/apiError.ts
frontend/src/lib/oauth.ts
frontend/src/main.tsx
frontend/src/pages/DeleteAccount.test.tsx
frontend/src/pages/ForgotPassword.tsx
frontend/src/pages/Login.tsx
frontend/src/pages/Register.tsx
frontend/src/pages/ResetPassword.tsx
frontend/src/pages/admin/AdminLayout.tsx
frontend/src/pages/admin/AdminLogin.tsx
frontend/src/pages/admin/ManageBookings.tsx
frontend/src/pages/partner/PartnerBookings.tsx
frontend/src/pages/partner/PartnerInventory.tsx
frontend/src/pages/partner/PartnerLayout.tsx
frontend/src/pages/user/BookingConfirmation.tsx
frontend/src/pages/user/BookingDetail.tsx
frontend/src/pages/user/MyBookings.tsx
frontend/src/pages/user/Profile.tsx
frontend/src/store/authStore.ts
frontend/tests/android-release-responsive.spec.ts
frontend/vercel.json
frontend/vite.config.ts
'@ -split '\r?\n'

if (@(git diff --cached --name-only).Count -ne 0) { throw 'Resolve existing staged changes before staging the release.' }
git switch -c release/android-1.0.1-internal
if ($LASTEXITCODE -ne 0) { throw 'Could not create the local release branch.' }
git add -A -- $vrsReleaseFiles
if ($LASTEXITCODE -ne 0) { throw 'Could not stage the release allowlist.' }
$vrsStaged = @(git diff --cached --name-only)
if (Compare-Object ($vrsReleaseFiles | Sort-Object) ($vrsStaged | Sort-Object)) { throw 'Staged paths differ from the release allowlist.' }
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'The staged diff contains whitespace errors.' }
git --no-pager diff --cached
if ((Read-Host 'Type COMMIT after reviewing the staged release diff') -cne 'COMMIT') { throw 'Commit was not approved.' }
git commit -m 'fix(release): prepare Android 1.0.1 with Google sign-in'
if ($LASTEXITCODE -ne 0) { throw 'The release commit failed.' }
git rev-parse HEAD
~~~

### 2. Promote Vercel and verify the public association

The owner can push the reviewed release branch after approving it. Coordinate automatic deployments before pushing so Render stays on the current revision until step 4. In Vercel, build the reviewed commit with Root Directory `frontend` and promote the resulting deployment to **Production**. In **Project Settings → Domains**, edit `vrindavansarthi.in`, set it to the same **Production** environment as `www.vrindavansarthi.in`, and remove its project-level redirect to `www`. Keep both names on the project. The repository route sends ordinary apex paths to `www` and serves both App Links exceptions directly. [Vercel domains](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)

Run from the repository root after the cutover. Both unauthenticated GETs must return HTTPS 200 at the original URL. The public statement must match the reviewed app-signing fingerprints. This verifies the public association.

~~~powershell
Set-Location -LiteralPath 'F:\vrindavan-sarthi'
$vrsCallbackUrl = 'https://vrindavansarthi.in/auth/android/callback.html'
$vrsAssociation = Invoke-WebRequest -UseBasicParsing -MaximumRedirection 0 -Uri 'https://vrindavansarthi.in/.well-known/assetlinks.json'
$vrsCallback = Invoke-WebRequest -UseBasicParsing -MaximumRedirection 0 -Uri $vrsCallbackUrl
if ($vrsAssociation.StatusCode -ne 200 -or $vrsAssociation.Headers['Content-Type'] -notmatch '^application/json(?:;|$)' -or
    $vrsCallback.StatusCode -ne 200 -or $vrsCallback.Headers['Content-Type'] -notmatch '^text/html(?:;|$)') {
    throw 'Both App Links URLs must respond directly with the expected HTTPS 200 content types.'
}
$vrsDal = $vrsAssociation.Content | ConvertFrom-Json
$vrsExpected = Get-Content -LiteralPath 'frontend/public/.well-known/assetlinks.json' -Raw | ConvertFrom-Json
$vrsLiveStatement = @($vrsDal | Where-Object {
    $_.target.namespace -eq 'android_app' -and $_.target.package_name -ceq 'com.vrindavansarthi.app' -and
    $_.relation -contains 'delegate_permission/common.handle_all_urls'
})
if ($vrsLiveStatement.Count -ne 1 -or
    (Compare-Object ($vrsExpected.target.sha256_cert_fingerprints | Sort-Object) ($vrsLiveStatement.target.sha256_cert_fingerprints | Sort-Object))) {
    throw 'The hosted association does not match the approved signing fingerprints.'
}
curl.exe --silent --show-error --head 'https://vrindavansarthi.in/hotels'
curl.exe --silent --show-error --head 'https://www.vrindavansarthi.in/auth/google/callback'
~~~

Expect the ordinary apex route to return 308 to `www` and the existing website OAuth callback to return 200. [Android's public association requirements](https://developer.android.com/training/app-links/configure-assetlinks)

### 3. Prove dispatch on a Play-installed build

The supplied 1.0 baseline manifest has no HTTPS App Link filter. If a Play-installed build with the exact filter is already available, verify dispatch on that build and reserve version code 2 for the final bundle if it is unused. Otherwise use section Q in **dispatch-proof** mode with code 2 if unused. Upload that 1.0.1 pilot to the existing **Internal testing** track and update a tester phone through Google Play. Keep the verification flag off for the pilot. Use a phone for each applicable Play signing group; the three testers can provide this coverage. Use the regular Internal testing track so the install carries the applicable Play app-signing certificate. [Internal testing](https://support.google.com/googleplay/android-developer/answer/9845334) · [Internal App Sharing signing](https://support.google.com/googleplay/android-developer/answer/9844679)

With one test phone connected, run the following on Android 12 or later. After re-verification, wait for Android to report the apex domain as `verified` with supported link handling allowed, and confirm that the unforced VIEW intent opens `com.vrindavansarthi.app/.MainActivity`. Repeat per applicable signing group. On Android 11 or earlier, tap the exact HTTPS callback from another app and observe the dispatch. Use the callback without OAuth data for this test. [Verify Android App Links](https://developer.android.com/training/app-links/verify-applinks)

~~~powershell
adb devices -l
adb shell pm set-app-links --package com.vrindavansarthi.app 0 all
adb shell pm verify-app-links --re-verify com.vrindavansarthi.app
adb shell pm get-app-links --user cur com.vrindavansarthi.app
adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'https://vrindavansarthi.in/auth/android/callback.html'
~~~

When signing identities need confirmation on a tester phone, pull the Play-installed base APK to a temporary location and inspect its certificate. Compare against the approved statement, then remove the temporary copy.

~~~powershell
$vrsBaseLine = adb shell pm path com.vrindavansarthi.app | Where-Object { $_ -match '^package:.*\/base\.apk\s*$' } | Select-Object -First 1
if (!$vrsBaseLine) { throw 'The Play-installed base APK was not found.' }
$vrsBase = ($vrsBaseLine -replace '^package:', '').Trim()
$vrsTmpApk = Join-Path $env:TEMP ('vrs-signer-' + [Guid]::NewGuid().ToString('N') + '.apk')
try {
    adb pull $vrsBase $vrsTmpApk
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the installed APK.' }
    & (Join-Path $env:LOCALAPPDATA 'Android\Sdk\build-tools\36.0.0\apksigner.bat') verify --print-certs $vrsTmpApk
    if ($LASTEXITCODE -ne 0) { throw 'The installed APK signature could not be verified.' }
} finally {
    if (Test-Path -LiteralPath $vrsTmpApk) { Remove-Item -LiteralPath $vrsTmpApk }
}
~~~

Google Play consumes the pilot version code. If the pilot used 2, confirm that 3 is unused and high enough to update it, or select the next available higher code. Change only `versionCode` in `frontend/android/app/build.gradle` for the final build and keep `versionName "1.0.1"`. With the stage clean, record that one-file change using the commands below. The signed-bundle script checks the entered code against Gradle and the generated manifest. [Play version codes](https://developer.android.com/studio/publish/versioning)

~~~powershell
Set-Location -LiteralPath 'F:\vrindavan-sarthi'
if (@(git diff --cached --name-only).Count -ne 0) { throw 'The Git index must be empty for the version-only commit.' }
git add -- frontend/android/app/build.gradle
if ($LASTEXITCODE -ne 0) { throw 'Could not stage the version-only change.' }
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'The staged version diff contains whitespace errors.' }
git --no-pager diff --cached
if ((Read-Host 'Type COMMIT after verifying the diff changes only versionCode') -cne 'COMMIT') { throw 'Version commit was not approved.' }
git commit -m 'chore(android): advance the internal testing version code'
if ($LASTEXITCODE -ne 0) { throw 'The version-only commit failed.' }
~~~

### 4. Enable Android on one guarded Render deployment

After the public and installed checks, the owner should set the following on the production **API web service** with **Save only**, then run **Manual Deploy → Deploy a specific commit** for the already-pushed reviewed release SHA containing the OAuth and startup guard changes. Keep the provider callback `https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/callback`, the website callback `https://www.vrindavansarthi.in/auth/google/callback`, and the existing Google credentials. [Render save modes](https://render.com/docs/configure-environment-variables) · [Deploy a specific commit](https://render.com/docs/deploys)

~~~text
API_SKIP_DB_BOOTSTRAP=true
SEED_ADMIN=false
GOOGLE_OAUTH_ANDROID_CALLBACK_URL=https://vrindavansarthi.in/auth/android/callback.html
~~~

Use the existing API start command, leave worker and cron services outside this rollout, confirm the health check is `/api/readiness`, and verify any pre-deploy command performs no database writes. Confirm the existing Settings document via a single authorized read or known evidence. Pause if it is absent because public `GET /api/settings` can create it. The startup flag disables Mongoose automatic index/collection creation before model imports and skips index and seed hooks. The OAuth index gate still checks the five existing readiness requirements. No schema or data provisioning is required by the candidate.

Confirm the Render deployment shows the new SHA and the log `[startup] API database bootstrap writes disabled.` Expect readiness HTTP 200, web and Android parameterless starts HTTP 400 `invalid_oauth_request`, and the website callback HTTP 200. A 503 `OAUTH_INDEXES_NOT_READY` or a missing startup log stops the rollout. For a necessary Android rollback, remove the callback and redeploy the guarded SHA with startup protection still enabled.

~~~powershell
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/readiness'
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/start'
curl.exe --silent --show-error --include 'https://vrindavan-sarthi-gla3.onrender.com/api/auth/google/v2/start?client=android'
~~~

### 5. Sign and distribute the Google-enabled 1.0.1

Run section Q in **google-enabled** mode after both App Links checks and the Render verification pass. The script prepares Android with `VITE_ANDROID_OAUTH_CALLBACK_URL=https://vrindavansarthi.in/auth/android/callback.html` and `VITE_ANDROID_OAUTH_APP_LINK_VERIFIED=true`, signs with the existing upload keystore, and verifies the AAB signer, metadata, and asset exclusions. Upload the validated AAB to **Internal testing**, then update the three existing phones through Google Play.

Use an existing Google-linked customer and an approved, unsuspended partner whose Google subject is already linked. Password-only accounts with a matching email require explicit account linking. The existing linking endpoint returns 501 pending reauthentication support, so a password-only partner must use the password path. Keep password and OTP sign-in and admin authentication on their existing routes. The public checks above create no OAuth transaction. Actual Google sign-in by authorized testers creates and consumes short-lived OAuth transaction records by design. If the no-write restriction extends to those routine records, live Google acceptance testing cannot run under it. [OAuth account linking contract](../backend/GOOGLE_OAUTH_V2.md#identity-account-linking-and-indexes)

On the three phones, verify customer Google, approved linked partner Google, default password/OTP access, cold and warm callback dispatch, and logout followed by force-stop/relaunch. Verify three-button and gesture navigation, status bar and keyboard spacing, and booking references and badges on the same build. No production-track promotion is needed.
