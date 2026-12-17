# Cypress System Test Report: Proactive Notification

## Test run

- **Date:** 2026-12-17
- **Spec:** `e2e/tests/proactive-notification.cy.js`
- **Result:** 11 passing, 0 failing
- **Backend unit tests:** 9 passing, 4 subtests passing
- **Runtime:** Cypress 15.21.2 / Electron
- **Database:** Microsoft SQL Server
- **Command:** `npm run cypress:proactive-notification`

## Use cases and scenario count

The supplied use-case model does not contain a separate UC 2.13 entry, but it is a documented application feature. This report still lists 11 system scenarios.

| Feature/use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Assigned-task reminder | 5 | 5 | Yes |
| Manager in-review reminder | 5 | 3 | **No** |
| Reminder read state | 5 | 1 | **No** |
| Completed-task exclusion | 5 | 2 | **No** |

The first assigned-task group has enough scenarios; the remaining proactive feature subflows are under five dedicated scenarios.

## Scenario-to-feature mapping

| Scenario | Feature(s) exercised |
|---|---|
| Pending-assignment reminder | Member self-reminder window |
| To-do/on-going reminders | Member status-window filtering |
| Manager in-review reminder | Manager team-reminder window |
| Assigned-user isolation | Reminder privacy |
| Member status exclusions | Status filtering |
| Manager status exclusions | Team status filtering |
| Completed-task exclusion | Terminal-state filtering |
| Reminder read confirmation | `is_read_remind` update |
| Non-manager team rejection | Role authorization |
| Project reminder reset | Unread-state reset |
| Personal-task exclusion | Personal privacy filter |

## Functional coverage contribution

Proactive Notification adds application behavior beyond the 23-item use-case model. It is not counted as an additional model use case unless the use-case model is updated.

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server and the backend using [src/backend/README.md](/Users/nguyenthidieu/Documents/GitHub/CS300_Project/src/backend/README.md), then start the frontend:

```bash
cd src/frontend
npm install
npm run dev
```

### 2. Install and run Cypress

```bash
cd e2e
npm install
npx cypress install
npm run cypress:proactive-notification
```

The suite creates assigned tasks in supported and unsupported statuses, sets project reminder read state, and verifies member/manager reminder API responses and UI read confirmation.
