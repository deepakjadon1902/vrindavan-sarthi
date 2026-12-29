# Vrindavan Sarthi — Phase 7 Android-Native Experience Optimization and Cross-Device UI/UX Stabilization Report

**Date:** 28 December 2026  
**Scope:** Phase 7 only  
**Application identity:** unchanged (`com.vrindavansarthi.app`)  
**Release/version/signing:** unchanged  
**Deployment:** not performed

## 1. Executive summary

Phase 7 presentation and Android WebView stabilization work is complete within the available workspace. The work improves Android viewport handling, safe-area behavior, system-bar contrast, keyboard-aware focus positioning, fixed mobile navigation spacing, and host-side Capacitor synchronization reliability. It does not change authentication, authorization, booking, payment, notification, API, database, or business rules.

The browser cross-device smoke matrix completed **162/162 checks with zero failures** across customer, partner, and administrator routes, widths from 320 px through 1440 px, and short/landscape viewport cases. The web type check, frontend test suite, lint, Android unit tests, Android-mode build, safe Capacitor synchronization, and final debug APK build were also completed.

Release-readiness is not claimed as fully complete because this host has no `adb` executable or connected emulator/physical device, and the unmodified Capacitor CLI still fails before sync on this Windows host with Node's `uv_os_get_passwd returned ENOMEM` error. A narrow, local `cap:sync:safe` wrapper succeeds without changing application behavior.

## 2. Initial Android UI/UX audit

The Phase 7 audit identified these presentation risks from the existing mobile views and source:

- Light application surfaces were paired with dark native/system-bar styling, creating a visible launch/status/navigation-bar contrast mismatch.
- Fixed customer navigation needed explicit bottom safe-area and content clearance so the last interactive content would not sit beneath the navigation bar.
- Full-height surfaces relied on generic viewport units and could be unstable when the Android keyboard or orientation changed the visual viewport.
- Focused form controls needed scroll margins so the Android IME would not cover the active field or action.
- Partner and administrator operational tables needed to remain horizontally scrollable rather than forcing every column into unreadable one-character wraps.
- Mobile operational controls needed consistent minimum touch sizing and clear focus treatment. The existing design token remains 48 px and was preserved.
- The existing public navbar emitted a browser warning for the invalid React DOM property `fetchPriority`; this was removed as a presentation/runtime-cleanliness fix.
- Capacitor synchronization was blocked by a host runtime error before Android asset copying began; this was diagnosed separately from application code.

## 3. Viewport, inset, and orientation issues addressed

- Added `interactive-widget=resizes-content` to the viewport metadata so keyboard resizing is expressed through the content viewport.
- Preserved `viewport-fit=cover` for the web surface while retaining the existing Android build behavior that lets native `SystemBars` own Android inset padding. This avoids double-applying native and CSS system-bar insets.
- Added `100vh`, `100svh`, and `100dvh` fallbacks to `.app-viewport`.
- Added `AndroidViewportCoordinator`, which is Android-only and exposes the current visual viewport width/height and keyboard state as presentation CSS state. It listens to resize, orientation, visual-viewport, focus-in, and focus-out events and removes all listeners and CSS variables on unmount.
- Added safe-area-aware document scroll padding and form-control scroll margins.
- Added bottom clearance to the public layout for the fixed customer navigation.
- Kept the existing horizontally scrollable table treatment for dense partner/admin tables; the outer document remains overflow-safe.

## 4. Changes implemented

### Android runtime presentation

- Native `SystemBars` remains configured with `insetsHandling: 'native'`.
- System-bar style changed to `LIGHT` to match the light application surface and produce readable dark system icons.
- Android launch/window background, status bar, and navigation bar were aligned to the application ivory surface.
- Android visual viewport/IME state is exposed only when Capacitor reports the Android platform.

### Web and mobile layout

- Added safe-area-aware scroll padding and input scroll margins.
- Added visual viewport height fallbacks for Android full-height surfaces.
- Marked the existing fixed customer navigation with stable presentation hooks and preserved its destinations and handlers.
- Preserved mobile drawers, sticky booking actions, modal scroll containers, and table overflow behavior.
- Removed the invalid `fetchPriority` DOM prop from the public navbar logo.

### Build tooling

- Added `frontend/scripts/cap-sync-safe.cjs`, a narrow host workaround that only replaces `os.userInfo()` after the exact `ERR_SYSTEM_ERROR` / `uv_os_get_passwd` failure is observed.
- Added the `frontend` script `cap:sync:safe`.
- The workaround does not alter the app ID, web bundle, native package, permissions, authentication, routes, APIs, or business logic.

## 5. Complete Phase 7 modified-file list

The Phase 7 changes are limited to these files and generated Android web assets:

- `frontend/src/components/AndroidViewportCoordinator.tsx` — new Android-only visual viewport coordinator.
- `frontend/src/App.tsx` — mounts the coordinator and preserves public mobile bottom-navigation layout clearance.
- `frontend/src/components/layout/CustomerMobileNav.tsx` — adds stable fixed-navigation presentation hooks; destinations and handlers are unchanged.
- `frontend/src/components/layout/Navbar.tsx` — removes the invalid `fetchPriority` DOM prop; existing profile-image behavior and navigation are preserved.
- `frontend/src/index.css` — safe-area, viewport, keyboard-focus, and overflow presentation rules.
- `frontend/index.html` — viewport `interactive-widget` and light theme-color metadata.
- `frontend/capacitor.config.ts` — Android `SystemBars` style set to `LIGHT`; app identity is unchanged.
- `frontend/android/app/src/main/res/values/styles.xml` — light Android window, launch, status-bar, and navigation-bar surface styling.
- `frontend/scripts/cap-sync-safe.cjs` — host-only Capacitor sync wrapper.
- `frontend/package.json` — adds the `cap:sync:safe` script only.
- `frontend/android/app/src/main/assets/` — regenerated by the successful Capacitor sync from the current `dist-android` bundle.

The worktree contains earlier Phase 1–6 changes and unrelated user changes in other files. They were preserved and not reset or cleaned by Phase 7.

## 6. System-bar and safe-area verification

- Native system-bar ownership remains explicit in `capacitor.config.ts` through `insetsHandling: 'native'`.
- The Android build continues to use the existing native inset architecture; Phase 7 did not add a second native/CSS inset layer.
- CSS safe-area values are used for web/edge cases and content spacing, while the Android coordinator only follows visual viewport and IME state.
- Launch/window backgrounds now match the light application shell instead of flashing a dark surface.
- Browser viewport checks found no document-level horizontal overflow at the tested widths.

## 7. Keyboard and focused-form verification

The browser matrix checked focused form visibility on login and other form routes at mobile and short viewport sizes. The focused control remained within the simulated viewport after the scroll-margin and viewport changes.

Android native keyboard behavior was not physically verified because no emulator or device was available. Existing Android `adjustResize` behavior was preserved; no keyboard plugin or form submission logic was changed.

## 8. Touch-target and interaction verification

- The existing global `--min-touch-target: 48px` token and `.touch-target` utility remain in force.
- Customer mobile navigation remains fixed, safe-area padded, and accessible without changing its route destinations.
- The existing partner/admin mobile controls and Phase 6 minimum sizing rules were preserved.
- Focus-visible outlines and reduced-motion behavior remain enabled.
- The matrix exercised navigation and focused controls without detecting accidental document overflow or blocked content.

## 9. Navigation and back-behavior verification

All tested customer, partner, and administrator routes rendered with a root element and passed the responsive matrix. Existing route guards, route paths, mobile drawer behavior, logout behavior, and the existing application back-navigation listener were preserved. No Phase 7 navigation or authorization behavior was rewritten.

Physical Android system-back behavior was not tested because no device/emulator was available.

## 10. Modal, sticky, and scroll-surface verification

- Public fixed customer navigation has bottom content clearance and a safe-area inset.
- Existing booking sticky actions remain above fixed customer navigation on mobile.
- Existing partner/admin drawers and modal surfaces retain internal scrolling.
- Dense operational tables remain intentionally horizontally scrollable instead of squeezing columns into unreadable wraps.
- The document root is protected against accidental horizontal overflow.

## 11. Typography and accessibility verification

- Existing brand/display and UI font tokens were preserved.
- The responsive matrix included narrow 320 px and 360 px widths to expose wrapping and truncation issues.
- Focus-visible styling and reduced-motion rules remain active.
- The navbar warning from the invalid `fetchPriority` React prop was removed.
- This report does not claim a formal WCAG audit, TalkBack audit, or OEM accessibility certification.

## 12. Customer-area result

Customer routes checked included the public home, hotels, rooms, cabs, tours, login, register, profile, bookings, room detail, hotel detail, and booking detail surfaces. These passed across the ten widths (`320`, `360`, `375`, `390`, `412`, `430`, `600`, `768`, `1024`, and `1440`) plus short/landscape cases. The 320 px home, 390 px hotels, and 390 px focused-login screenshots are included as evidence.

Evidence:

- `phase7-home-320-browser.png`
- `phase7-hotels-390-browser.png`
- `phase7-login-focus-390-browser.png`

## 13. Partner-area result

Partner dashboard, inventory, listings, bookings, availability, rates, payments, communications, bank details, profile settings, QR scanning, and add-property routes were checked with partner-role fixtures. The 390 px partner dashboard passed, including the onboarding/operations content and mobile layout. No partner API, approval, payout, or onboarding business rule was changed.

Evidence:

- `phase7-partner-dashboard-390-browser.png`

## 14. Administrator/staff result

The Phase 6 administrator route set was included in the Phase 7 cross-device pass with administrator-role fixtures, including dashboard, inventory, bookings, cabs, hotels, tours, users, partners, requests, payments, payouts, reports, revenue, notifications, audit logs, support, policies, roles, settings, deletion, careers, availability, and login surfaces. The 390 px dashboard and table evidence passed without document-level horizontal overflow. Existing guards and permission checks were preserved.

Evidence:

- `phase7-admin-dashboard-390-browser.png`
- `phase7-admin-table-390-browser.png`

## 15. ENOMEM investigation

The failure was isolated to the host before Capacitor sync:

```text
SystemError [ERR_SYSTEM_ERROR]: A system error occurred:
uv_os_get_passwd returned ENOMEM (not enough memory)
...
at os.userInfo (node:os:305:11)
```

The failure occurred in Capacitor CLI terminal-information setup, not in the application bundle or Android Gradle project. At the time of verification, the host reported approximately 7.87 GiB total visible memory, approximately 1.67 GiB free physical memory, and approximately 379 GiB free on drive F. Node was `v24.11.1`, npm was `11.6.2`, Java was OpenJDK `21.0.13` LTS, Capacitor CLI was `8.6.2`, and Gradle was `9.5.1`.

## 16. Standard sync and safe-sync result

- `npm.cmd run cap:sync` — **failed on this host** before sync with `uv_os_get_passwd returned ENOMEM`.
- `npm.cmd run cap:sync:safe` — **passed**. It copied the Android web assets, generated `capacitor.config.json`, updated Android plugins, and completed Capacitor sync.

The safe wrapper is intentionally narrow and only activates for the exact host error. It is a build-host compatibility measure, not an application runtime feature.

## 17. Android asset freshness

The final Android-mode web build completed before the successful safe sync. The synchronized `frontend/dist-android` output contained **166 files** totaling **5,671,069 bytes**. The resulting Android assets were then used for the Gradle debug APK build.

## 18. Automated test results

- TypeScript: `npx.cmd tsc --noEmit` — passed.
- Frontend unit tests: **16 test files passed; 147 tests passed**.
- ESLint: passed with **0 errors and 16 pre-existing warnings**. The warnings are React hook dependency warnings in existing customer, partner, and admin files.
- `git diff --check`: passed; only existing line-ending normalization warnings were reported.
- Android JVM tests: `./gradlew.bat testDebugUnitTest` — passed.
- Cross-device responsive smoke: **162 checks, 0 failures**.

Cross-device evidence is recorded in `phase7-cross-device-smoke.json`. It is browser viewport simulation with role-aware fixtures, not a physical-device certification.

## 19. Website regression result

The same responsive browser matrix passed for the website routes. No Android-only component renders on the website because `AndroidViewportCoordinator` exits unless Capacitor reports the Android platform. Website navigation, footer, route guards, forms, and business actions were not intentionally changed by Phase 7.

## 20. Android build result

- Android-mode Vite build: passed.
- Capacitor safe sync: passed.
- Gradle debug unit tests: passed.
- Final quiet `assembleDebug`: **exit code 0**.
- App ID, version, and signing configuration were not changed.

## 21. Emulator and physical-device results

### Browser simulation

Passed: 162/162 checks across customer, partner, and administrator routes, mobile widths, desktop widths, short-height, and landscape-shaped viewports.

### Android emulator

Not run. `adb` was not available on the host.

### Physical Android device

Not run. No device connection was available, and no physical-device result is being inferred from browser simulation.

## 22. Unresolved QA defects

The following existing defects remain outside Phase 7’s presentation-only scope and are not claimed as functionally closed:

- VRS-QA-001 offline connectivity/error handling.
- VRS-QA-002 backend cold start/server availability.
- VRS-QA-003 Google OAuth availability/configuration.
- VRS-QA-004 Google authentication branding.
- VRS-QA-005 profile-picture upload/storage behavior.
- VRS-QA-007 partner registration visibility.
- VRS-QA-008 partner onboarding workflow.
- VRS-QA-009 partner/property approval consistency.
- VRS-QA-010 broader end-to-end admin/partner mobile functionality.
- VRS-QA-011 Razorpay room-price mismatch.
- VRS-QA-012 incomplete-booking expiry.
- VRS-QA-013 booking progress recovery after reload.
- VRS-QA-014 booking notification/alarm delivery.

VRS-QA-006 footer text correction was already handled in the earlier UI phase and was not changed in Phase 7.

VRS-ENH-001 was not implemented, moved, exposed, or disclosed. Existing administrative authentication, route guards, and authorization behavior were preserved.

## 23. Design decisions and limitations

- Native Android owns system-bar insets; CSS owns content spacing and browser safe-area fallbacks. This avoids a double-inset layout.
- The visual viewport coordinator is intentionally presentation-only and Android-gated.
- The host workaround is opt-in through `cap:sync:safe`; the standard command remains unchanged and its host failure is documented rather than hidden.
- Browser viewport simulation is strong regression evidence for layout, but it cannot prove OEM WebView behavior, TalkBack, real IME animations, gesture navigation, three-button navigation, thermal/performance behavior, or physical camera/GPS permissions.
- No production deployment, release signing, app identity change, version change, or backend migration was performed.

## 24. Business logic and security unchanged

Phase 7 did not change:

- authentication or OAuth callbacks;
- administrator, partner, or customer authorization;
- route guards or RBAC;
- booking, room, inventory, approval, payout, payment, notification, or pricing logic;
- backend APIs, database schemas, sessions, logout, or account switching;
- the confidential VRS-ENH-001 administrative access requirement.

The only new runtime logic is the Android-only presentation coordinator, which sets CSS viewport/keyboard state and cleans up its listeners.

## 25. Exact APK path

```text
F:\vrindavan-sarthi\frontend\android\app\build\outputs\apk\debug\app-debug.apk
```

APK size: **17,564,658 bytes**  
SHA-256: `37EF861C4B3DEFC8EEA18746501FA8D23FDAC48CA43F387E7D5021C181C4DA67`

## 26. Blockers and handoff

Phase 7 implementation is complete for the source and build environment. Before release approval, the remaining blockers are:

1. Run the APK on at least one physical Android device and one emulator when available, including Android keyboard, system-back, orientation, gesture/three-button navigation, TalkBack, and OEM WebView checks.
2. Decide whether the repository should standardize on the successful `cap:sync:safe` command for this host class or upgrade/replace the host Node/Capacitor toolchain so standard `cap sync` no longer hits `uv_os_get_passwd` ENOMEM.
3. Retest the unresolved QA defects listed above through their appropriate functional/backend test plans.

No Phase 8 work was started.
