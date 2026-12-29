# Cypress System Test Report: Proactive Notification (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/proactive-notification.cy.js`
- **Result:** 25 passing, 0 failing (25 total scenarios, verified live in 28s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 28s
- **Command:** `python3 scripts/system_testing_agent.py --component proactive-notification`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| UC 2.19 Proactive Notification | 5 | 25 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-PN-01: defaults a new project to one day | Pass |
| `2` | TC-PN-02: manager saves the minimum interval and it persists | Pass |
| `3` | TC-PN-03: manager can save a whole-minute interval above the minimum | Pass |
| `4` | TC-PN-04: rejects invalid reminder intervals without changing the saved value | Pass |
| `5` | TC-PN-05: member cannot change manager settings | Pass |
| `6` | TC-PN-06: member cannot impersonate the manager to change cadence | Pass |
| `7` | TC-PN-07: member receives assigned pending, to-do, and ongoing tasks | Pass |
| `8` | TC-PN-08: member does not receive another member’s or a personal task | Pass |
| `9` | TC-PN-09: member excludes in-review and completed tasks | Pass |
| `10` | TC-PN-10: member is reminded about active rework child task but excludes rework-requested parent | Pass |
| `11` | TC-PN-11: manager receives team review tasks but not other team statuses | Pass |
| `12` | TC-PN-12: member cannot request manager team reminders | Pass |
| `13` | TC-PN-13: another user cannot read a member’s reminders by changing the path | Pass |
| `14` | TC-PN-14: malformed scope and missing project are rejected | Pass |
| `15` | TC-PN-15: opening the task from the reminder marks it read | Pass |
| `16` | TC-PN-16: a failed mark-read displays an error and retry succeeds | Pass |
| `17` | TC-PN-17: updating the project reminder timestamp resets both read flags | Pass |
| `18` | TC-PN-18: reminder action remains visible and keyboard operable on mobile viewport | Pass |
| `19` | TC-PN-28: manager changes reminder cadence in project settings | Pass |
| `20` | TC-PN-20: notifications inbox lists notifications, filters tabs, and marks all as read | Pass |
| `21` | TC-PN-21: project invitation UI displays InvitationPrompt/InvitationActions and accepts invitation via /notifications | Pass |
| `22` | TC-PN-22 (Coverage Batch): invitation decline 500 error & success, plus summary_created inbox card click | Pass |
| `23` | TC-PN-23: NotificationList renders due-date urgency labels, all event types, and opens CheckInModal on reminder click | Pass |
| `24` | TC-PN-24: Notifications inbox handles GET 500 error recovery and mark-all-read 500 retry | Pass |
| `25` | TC-PN-25: AlertsButton opens NotificationsDrawer and GestureMonitorCard opens CheckInModal for member & manager | Pass |

## Turn 2 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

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

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/notifications/AlertsButton.tsx` | 100.00% (4/4) | 100.00% (2/2) | 100.00% (2/2) | 100.00% (4/4) |
| `src/features/notifications/CheckInModal.tsx` | 96.30% (26/27) | 68.18% (15/22) | 100.00% (6/6) | 96.15% (25/26) |
| `src/features/notifications/GestureMonitorCard.tsx` | 100.00% (14/14) | 96.30% (26/27) | 100.00% (3/3) | 100.00% (12/12) |
| `src/features/notifications/InboxActions.tsx` | 100.00% (2/2) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (2/2) |
| `src/features/notifications/InvitationActions.tsx` | 94.12% (16/17) | 46.15% (6/13) | 100.00% (6/6) | 94.12% (16/17) |
| `src/features/notifications/InvitationCard.tsx` | 0.00% (0/11) | 0.00% (0/9) | 0.00% (0/4) | 0.00% (0/10) |
| `src/features/notifications/InvitationPrompt.tsx` | 77.78% (35/45) | 58.33% (21/36) | 81.82% (9/11) | 75.68% (28/37) |
| `src/features/notifications/NotificationList.tsx` | 92.00% (46/50) | 75.34% (55/73) | 92.86% (13/14) | 92.86% (39/42) |
| `src/features/notifications/NotificationsDrawer.tsx` | 83.33% (20/24) | 93.33% (14/15) | 81.82% (9/11) | 83.33% (20/24) |
| `src/features/notifications/logic.ts` | 51.16% (22/43) | 55.00% (22/40) | 92.31% (12/13) | 62.50% (20/32) |
| `src/features/notifications/useInbox.ts` | 94.44% (68/72) | 82.14% (23/28) | 96.97% (32/33) | 95.38% (62/65) |
| `src/features/notifications/useNotifications.ts` | 85.83% (109/127) | 78.08% (57/73) | 89.29% (25/28) | 87.93% (102/116) |
| `src/pages/Notifications/NotificationsPage.tsx` | 100.00% (1/1) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (1/1) |
| `src/services/api/inbox.ts` | 87.88% (58/66) | 71.64% (48/67) | 93.33% (14/15) | 96.43% (54/56) |
| `src/services/api/notifications.ts` | 85.71% (18/21) | 51.61% (16/31) | 100.00% (10/10) | 89.47% (17/19) |
| `src/services/api/reminders.ts` | 58.33% (7/12) | 30.00% (3/10) | 50.00% (2/4) | 58.33% (7/12) |
| **Total (proactive-notification FE — 16 files)** | **83.21% (446/536)** | **69.06% (308/446)** | **89.51% (145/162)** | **86.11% (409/475)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/reminder.py` | 100.00% (5/5) | 100.00% (1/1) | 100.00% (0/0) |
| `app/routers/notification_router.py` | 82.88% (92/111) | 100.00% (5/5) | 71.88% (23/32) |
| `app/routers/reminder_router.py` | 95.83% (23/24) | 100.00% (2/2) | 75.00% (3/4) |
| `app/schemas/notification.py` | 100.00% (24/24) | 100.00% (0/0) | 100.00% (0/0) |
| `app/schemas/reminder.py` | 100.00% (24/24) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/notifications/dispatcher.py` | 85.71% (36/42) | 100.00% (1/1) | 81.25% (13/16) |
| `app/services/notifications/listener.py` | 100.00% (4/4) | 100.00% (1/1) | 100.00% (0/0) |
| `app/services/notifications/repository.py` | 77.78% (70/90) | 100.00% (6/6) | 61.11% (11/18) |
| `app/services/notifications/service.py` | 100.00% (23/23) | 100.00% (5/5) | 100.00% (2/2) |
| `app/services/notifications/sse_manager.py` | 100.00% (17/17) | 100.00% (4/4) | 75.00% (3/4) |
| `app/services/reminders/service.py` | 98.51% (66/67) | 100.00% (6/6) | 91.67% (11/12) |
| **Total (proactive-notification BE — 11 files)** | **89.10% (384/431)** | **100.00% (31/31)** | **75.00% (66/88)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component proactive-notification
```
