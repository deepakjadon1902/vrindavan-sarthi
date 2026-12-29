# Stage 3 Physical Android Verification Report

**Report date:** 29 December 2026  
**Status:** **Blocked — no authorized physical device, emulator or ADB session was available in this workspace**

## Evidence boundary

No physical Android test is claimed. The browser viewport screenshots and the 390×844 route audit are simulations and are kept separate from this report. No application was installed over the Google Play closed-testing build and no tester phone was uninstalled or modified.

## Fresh artifact prepared for device testing

| Field | Value |
|---|---|
| APK | `frontend/android/app/build/outputs/apk/debug/app-debug.apk` |
| SHA-256 | `2C1659F56AD45DF48A371A41FE20B0FF033F073DA9385ECD189138D8983E7EDA` |
| Size | 14,984,452 bytes |
| Application ID | `com.vrindavansarthi.app` |
| Version name/code | `1.0.1` / `3` |
| Minimum SDK | 24 |
| Target SDK | 36 |
| Signing | Debug signing; not compatible evidence for a Play-update install unless signing compatibility is independently confirmed |
| Build | `gradlew.bat assembleDebug --console=plain` — `BUILD SUCCESSFUL` |
| Asset source | Android-mode Vite build, safe Capacitor sync, marker `vrs-android-production-api-v2` |

## Device allocation result

| Planned device | Assigned responsibility | Manufacturer/model | Android version | Navigation mode | Result | Evidence |
|---|---|---|---|---|---|---|
| Phone 1 | Customer homepage/discovery/navigation | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 2 | Hotels/rooms/booking | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 3 | Google login/logout/profile upload | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 4 | Offline/recovery | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 5 | Hotel partner operations | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 6 | Cab partner operations | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 7 | Notifications/TalkBack/accessibility | Not available | Not available | Not available | Blocked | Owner/device evidence required |
| Phone 8 | Authorized admin/staff operations | Not available | Not available | Not available | Blocked | Owner/device evidence required |

## Required owner-run device procedure

Use dedicated authorized test devices. Do not uninstall or overwrite the current Google Play closed-testing application without owner approval. First record `adb devices -l`, manufacturer/model, Android version, navigation mode, display/font scaling, APK hash and account role.

For each device, run:

1. Install only after confirming debug signing compatibility; otherwise use a dedicated device.
2. Cold launch, Android back, gesture back, three-button navigation and status/navigation-bar inset checks.
3. Customer homepage → search → property → room → booking form → background/resume → restart.
4. Google login, cancellation, logout, account switching and browser-to-app return.
5. Profile picker with PNG/JPEG/WebP, oversized/invalid/cancelled files, upload progress, refresh, logout/login and restart.
6. Wi-Fi/mobile-data/airplane-mode transitions, image/map fallback, retry and interrupted profile/booking operations.
7. Partner and administrator role flows using synthetic authorized accounts only; verify suspension/rejection and unauthorized route denial.
8. Notification permission grant/deny, foreground/background/locked delivery, tap/deep-link, channel sound, muted channel, volume, Do Not Disturb and duplicate-event behavior.
9. Larger font/display scale, TalkBack, keyboard opening/dismissal, landscape, cutouts and scroll reachability.

Capture a screenshot or screen recording for every failed or device-specific observation and fill the per-scenario table from `phase8-physical-android-test-checklist.md`. Do not mark a scenario passed from browser simulation.

## Current device verdict

**Physical Android verification: Blocked.** The debug artifact is ready for controlled device testing, but Stage 3 cannot claim Android-native acceptance until owner-supplied device evidence is available. This is a release blocker and carries into the Stage 4 prerequisites report.

## Continuation owner action

Connect at least one of the allocated test phones with USB debugging enabled and provide the output of `adb devices -l` plus manufacturer/model/Android version. Use the APK fingerprint in this report to install only on a dedicated compatible device. Do not replace the Play closed-testing installation without signing-compatibility approval. Until that evidence is supplied, all physical rows above remain **Blocked**.
