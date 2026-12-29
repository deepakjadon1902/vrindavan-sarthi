# Phase 8 Physical Android Test Checklist

Project: Vrindavan Sarthi  
APK under test: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`  
Package: `com.vrindavansarthi.app`  
Build type: debug; version name `1.0.1`; version code `3`  
SHA-256: `FD825979E17141A898E7099F61CD9C28326D1F09176D46524B05D12039527C24`

This checklist is intentionally left for the project owner and authorized closed testers. No physical Android device, emulator or ADB connection was available during Phase 8, so no device results are fabricated here.

## Tester record

| Field | Value |
|---|---|
| Device allocation | Phone 1 / 2 / 3 / 4 / 5 / 6 / 7 / 8 |
| Manufacturer and model | |
| Android version | |
| Navigation mode | Gesture / three-button |
| Font scale | Default / increased: ____ |
| Display size | Default / increased: ____ |
| APK fingerprint verified | Yes / No |
| Date and tester | |
| Network condition | Wi-Fi / 4G / 5G / offline transition |

## Evidence rules

- Use only authorized test accounts and test data.
- Do not make real payments, modify production records, approve partners, change financial ledgers or perform destructive admin operations.
- Record the exact route, account role, expected result, actual result and screenshot/screen-recording filename.
- Mark a scenario `BLOCKED` when the device, role, backend environment or test data is unavailable; never convert a blocked scenario into a pass.
- Report functional defects separately from visual defects.
- Do not document or photograph the confidential VRS-ENH-001 admin gateway location.

## Phone allocation and scenarios

### Phone 1 — customer discovery and navigation

- [ ] Install the recorded APK and launch from a cold start.
- [ ] Verify status bar, navigation bar, cutout handling and first usable homepage.
- [ ] Open the customer navigation and bottom navigation where available.
- [ ] Check homepage, hotels, rooms, cabs, tours and empty states.
- [ ] Rotate portrait to landscape and back.
- [ ] Background the app, resume it and restart it.
- [ ] Capture homepage and navigation evidence.

### Phone 2 — property details and booking presentation

- [ ] Open a valid property from discovery.
- [ ] Verify image aspect ratios, gallery gestures, property information and amenities.
- [ ] Select dates, guests and a room using authorized test data.
- [ ] Verify sticky booking actions, summaries, validation and displayed totals against the test response.
- [ ] Open a room detail route and return with system back.
- [ ] Capture property details and booking-summary evidence.

### Phone 3 — authentication, keyboard and profile

- [ ] Test login, registration, logout and session restoration with an authorized test account.
- [ ] Test Google sign-in only in an authorized configured environment; record provider errors without exposing tokens.
- [ ] Open the keyboard for every important form and confirm fields/actions remain usable.
- [ ] Open profile settings, choose a device photo, save it, restart the app and verify the avatar remains synchronized.
- [ ] Test increased font and display scaling.
- [ ] Capture keyboard and profile evidence.

### Phone 4 — network and error presentation

- [ ] Load the homepage on stable connectivity.
- [ ] Disable connectivity during discovery and record the visible error/empty state.
- [ ] Restore connectivity and use the existing retry action.
- [ ] Check broken image and map fallback presentation without changing backend data.
- [ ] Repeat once on a slower network condition.
- [ ] Record any cold-start or OAuth availability issue as a functional defect, not a UI pass.

### Phone 5 — hotel partner panel

- [ ] Sign in with an authorized hotel partner account.
- [ ] Verify dashboard, onboarding status, My Hotels and listing forms.
- [ ] Verify room types, room numbers, inventory, availability and rates remain readable.
- [ ] Test long property names, empty states, edit/delete/view touch targets and keyboard behavior.
- [ ] Review bookings, payments, bank details, settlements, notifications, profile and terms screens.
- [ ] Do not alter approval or payout state unless explicitly authorized.

### Phone 6 — cab partner panel

- [ ] Sign in with an authorized cab partner account.
- [ ] Verify dashboard, cab listings, add/edit cab form and operational status.
- [ ] Verify rates, bookings, payments, bank details, settlements, notifications and profile.
- [ ] Test long vehicle/operator values and keyboard-open forms.
- [ ] Verify QR scanning presentation only with an authorized test QR and test environment.

### Phone 7 — accessibility and navigation modes

- [ ] Repeat representative customer flows in gesture navigation.
- [ ] Repeat representative flows in three-button navigation.
- [ ] Enable TalkBack and verify navigation order, button names, field labels, dialogs and status announcements.
- [ ] Enable larger text/display size and verify no clipping or hidden actions.
- [ ] Check focus movement, modal dismissal, bottom-sheet positioning and reduced-motion preference where available.
- [ ] Record TalkBack and navigation mode evidence.

### Phone 8 — authorized administrator and staff

- [ ] Sign in through the existing secure administrator route with an authorized test account.
- [ ] Verify dashboard, navigation drawer, tables, filters, approvals, finance views, settings and audit views.
- [ ] Verify mobile and landscape layouts, long values, empty states and touch targets.
- [ ] Verify unauthorized customer/partner accounts do not expose admin operations.
- [ ] Verify logout, session expiry and account switching after app restart.
- [ ] Keep the confidential admin gateway location out of screenshots and reports.

## Per-scenario result sheet

| Scenario ID | Route / flow | Expected result | Actual result | Status | Evidence file | Defect ID |
|---|---|---|---|---|---|---|
| AND-P8-01 | Cold launch | Main interface becomes usable without clipped system insets | | | | |
| AND-P8-02 | Customer discovery | Navigation and listing states remain usable | | | | |
| AND-P8-03 | Property detail | Gallery, details and booking action remain usable | | | | |
| AND-P8-04 | Keyboard form | Fields and primary action remain visible and reachable | | | | |
| AND-P8-05 | Profile photo | Device upload autosaves and synchronizes to profile/avatar | | | | |
| AND-P8-06 | Offline transition | Existing error/retry state is understandable | | | | |
| AND-P8-07 | Partner operations | Operational controls are readable and tappable | | | | |
| AND-P8-08 | Admin operations | Authorized screens work; unauthorized access remains blocked | | | | |
| AND-P8-09 | Gesture navigation | Insets and back behavior are correct | | | | |
| AND-P8-10 | Three-button navigation | Insets and back behavior are correct | | | | |
| AND-P8-11 | TalkBack | Controls, labels, dialogs and status are announced meaningfully | | | | |
| AND-P8-12 | Background/resume/restart | Session and visible state follow existing rules | | | | |

## Sign-off

| Reviewer | Role | Date | Result | Notes |
|---|---|---|---|---|
| | | | PASS / FAIL / BLOCKED | |

