# Cypress System Test Report: Proactive Notification

## Test run

- **Date:** 2026-12-17
- **Spec:** `cypress/e2e/proactive-notification.cy.js`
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
