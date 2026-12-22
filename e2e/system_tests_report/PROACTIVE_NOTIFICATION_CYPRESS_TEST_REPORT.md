# Cypress System Test Report: Proactive Notification (Turn 2)

## Test run

- **Date:** 2026-12-22
- **Turn:** Turn 2 (Production code frozen; real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/proactive-notification.cy.js`
- **Result:** 14 passing, 5 failing (19 total scenarios executed)
- **Runtime:** Docker backend container, Vite frontend, Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server
- **Duration:** 2 minutes, 38 seconds
- **Command:** `npm run cypress:proactive-notification`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`, UC 2.19
- **Test-plan reference:** `docs/test/Test_Plan.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| UC 2.19 Proactive Notification | 5 | 19 executed plus 9 planned cases in the system-test inventory | Yes for automated execution |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-PN-01` | New-project reminder interval defaults to 1440 minutes | Pass |
| `TC-PN-02` | Manager saves and persists 30-minute interval | Pass |
| `TC-PN-03` | Manager saves and persists 31-minute interval | Pass |
| `TC-PN-04` | Invalid reminder intervals return 422 and leave saved value unchanged | Pass |
| `TC-PN-05` | Member cannot change manager reminder settings | **Fail** (HTTP 500 instead of 403) |
| `TC-PN-06` | Member cannot impersonate manager reminder settings | **Fail** (HTTP 200 instead of 401/403) |
| `TC-PN-07` | Member receives pending, to-do, and ongoing assigned reminders | Pass |
| `TC-PN-08` | Member reminder isolation excludes other-assignee and personal tasks | Pass |
| `TC-PN-09` | Member reminder scope excludes in-review and done tasks | Pass |
| `TC-PN-10` | Member receives rework-requested reminders | **Fail** (response was empty) |
| `TC-PN-11` | Manager team scope receives only in-review reminders | Pass |
| `TC-PN-12` | Member cannot read manager team scope | Pass |
| `TC-PN-13` | Cross-user reminder access is rejected | **Fail** (HTTP 200 instead of 401/403) |
| `TC-PN-14` | Invalid reminder scope and missing project ID return 422 | Pass |
| `TC-PN-15` | Reminder dialog View task action marks project reminder read | Pass |
| `TC-PN-16` | Mark-read 503 recovery and retry | Pass |
| `TC-PN-17` | Reminder timestamp update resets project-member read flags | Pass |
| `TC-PN-18` | Mobile reminder keyboard activation | **Fail** (no mark-read request after Enter) |
| `TC-PN-28` | Manager UI changes cadence to 31 minutes and persistence is confirmed | Pass |

## Turn 2 Defects Exposed (Production Code Frozen)

1. **`TC-PN-05` (`project settings`):** The member settings PATCH returned HTTP `500` instead of HTTP `403`.
2. **`TC-PN-06` (`project settings identity`):** The member bearer token targeting the manager user ID returned HTTP `200` instead of HTTP `401` or `403`; cross-identity authorization is missing or incorrect.
3. **`TC-PN-10` (`member reminder query`):** The member reminder response was empty and omitted the SQL-seeded `rework-requested` task. Product interpretation of whether rework belongs in proactive member reminders requires confirmation.
4. **`TC-PN-13` (`reminder identity`):** The manager bearer token targeting the member reminder path returned HTTP `200` instead of HTTP `401` or `403`; cross-user reminder access was not rejected.
5. **`TC-PN-18` (`mobile reminder keyboard action`):** At `375x812`, the reminder and focused View task button were visible, but Cypress native Enter did not generate a mark-read request within 15 seconds.

## Planned manual and non-automated scenarios

| Scenario | Intended coverage | Status |
|---|---|---|
| `TC-PN-19` | Real cadence scheduling with no early delivery and recurrence after 30 minutes | Not run |
| `TC-PN-20` | Real Discord and Telegram scheduled reminder delivery | Not run |
| `TC-PN-21` | Authorized SAST/DAST reminder endpoint scans | Not run |
| `TC-PN-22` | 24-hour worker soak | Not run |
| `TC-PN-23` | WCAG 2.2 AA automated and manual accessibility audit | Not run |
| `TC-PN-24` | Browser/OS pairwise compatibility matrix | Not run |
| `TC-PN-25` | Core backend branch-coverage CI gate | Not run |
| `TC-PN-26` | 50-100 concurrent-user load test below 500 ms | Not run |
| `TC-PN-27` | Student think-aloud and SUS >=75 | Not run |

These scenarios require external infrastructure, controlled scheduling time, dedicated messaging accounts, security tooling, load tooling, accessibility tooling, or human participants and were not executable by this Cypress run.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

Coverage scope includes only the 19 scenarios that can run automatically in this Cypress spec (`TC-PN-01`–`TC-PN-18` and `TC-PN-28`). The nine planned non-automated scenarios (`TC-PN-19`–`TC-PN-27`) are excluded.

### Frontend

| File | Statements | Branch | Functions | Lines |
|---|---:|---:|---:|---:|
| `src/services/api/notifications.ts` | 38.89% (7/18) | 7.69% (2/26) | 25.00% (2/8) | 64.10% (25/39) |
| `src/services/api/reminders.ts` | 58.33% (7/12) | 27.27% (3/11) | 50.00% (2/4) | 76.00% (19/25) |
| `src/services/api/projectSettings.ts` | 35.62% (26/73) | 23.21% (13/56) | 37.50% (6/16) | 46.03% (58/126) |
| `src/features/notifications/useNotifications.ts` | 66.67% (76/114) | 69.88% (58/83) | 56.00% (14/25) | 96.45% (190/197) |
| `src/features/notifications/NotificationsDrawer.tsx` | 65.00% (26/40) | 50.00% (10/20) | 46.15% (6/13) | 100.00% (172/172) |
| `src/features/notifications/NotificationList.tsx` | 22.97% (17/74) | 6.58% (5/76) | 15.79% (3/19) | 19.78% (55/278) |
| `src/features/project-settings/useProjectSettings.ts` | 32.26% (20/62) | 60.00% (6/10) | 43.33% (13/30) | 67.29% (72/107) |
| `src/features/project-settings/ProjectSettingsScreen.tsx` | 75.00% (57/76) | 69.09% (38/55) | 56.00% (14/25) | 100.00% (563/563) |
| `src/pages/Notifications/NotificationsPage.tsx` | 52.94% (9/17) | 41.67% (5/12) | 40.00% (2/5) | 43.18% (19/44) |
| `src/pages/ProjectSettings/ProjectSettingsPage.tsx` | 74.07% (20/27) | 42.31% (11/26) | 83.33% (5/6) | 100.00% (75/75) |
| **Total (Proactive Notification FE)** | **51.66% (265/513)** | **40.27% (151/375)** | **44.37% (67/151)** | **76.75% (1248/1626)** |

Frontend coverage was collected with `VITE_COVERAGE=true` and `vite-plugin-istanbul` during the live automated run.

### Backend

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/routers/reminder_router.py` | 100.00% (19/19) | 100.00% (2/2) | 100.00% (0/0) |
| `app/routers/notification_router.py` | 65.42% (70/107) | 100.00% (5/5) | 25.00% (7/28) |
| `app/routers/project_router.py` | 47.59% (69/145) | 100.00% (17/17) | 12.50% (2/16) |
| `app/services/reminders/service.py` | 98.51% (66/67) | 100.00% (6/6) | 91.67% (11/12) |
| `app/services/notifications/repository.py` | 38.10% (32/84) | 100.00% (6/6) | 18.75% (3/16) |
| `app/services/notifications/service.py` | 91.30% (21/23) | 55.56% (5/9) | 100.00% (2/2) |
| `app/services/notifications/dispatcher.py` | 80.00% (32/40) | 100.00% (1/1) | 57.14% (8/14) |
| `app/services/notifications/listener.py` | 87.80% (36/41) | 100.00% (1/1) | 66.67% (8/12) |
| `app/services/notifications/sse_manager.py` | 94.12% (16/17) | 100.00% (4/4) | 50.00% (2/4) |
| `app/services/projects/repository.py` | 40.82% (189/463) | 100.00% (36/36) | 23.94% (34/142) |
| `app/services/projects/service.py` | 42.11% (48/114) | 54.17% (26/48) | 0.00% (0/36) |
| `app/schemas/reminder.py` | 100.00% (24/24) | 100.00% (0/0) | 100.00% (0/0) |
| `app/schemas/notification.py` | 100.00% (22/22) | 100.00% (0/0) | 100.00% (0/0) |
| **Total (Proactive Notification BE)** | **55.23% (644/1166)** | **80.74% (109/135)** | **27.30% (77/282)** |

Backend coverage was collected with `python -m coverage run --branch --source=app -m app.main` in Docker during the live automated run.

## How to run this system test

1. Provision disposable Microsoft SQL Server fixtures and an isolated backend/frontend.
2. Start the backend on port `8000` and the frontend on port `5173`.
3. Configure test-only messaging accounts only if TC-PN-19/20 are explicitly part of the run.
4. Run:

```bash
cd e2e
npm install
npx cypress install
npm run cypress:proactive-notification
```

Run only against a disposable database. Record the Cypress result, runtime, browser, duration, HTTP observations, and cleanup outcome before assigning Pass or Fail.
