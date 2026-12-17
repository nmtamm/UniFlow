# Cypress System Test Report: Proactive Notification

## Scope

This suite provides automated system/UI coverage for proactive notifications and inactivity check-ins:

- Member reminders for assigned tasks
- Manager reminders for tasks waiting in review
- Reminder read confirmation
- Completed-task and personal-task exclusion
- Project reminder reset behavior

The scenarios exercise the live React frontend, FastAPI reminder APIs, and Microsoft SQL Server database.

## Use cases and features tested

| Use case | Feature coverage | Scenarios |
|---|---|---|
| Member task reminder | `pending-accept`, `to-do`, and `on-going` tasks assigned to the signed-in member | 3 member reminder scenarios |
| Manager review reminder | Manager team scope returns only `in-review` tasks | 2 manager scope scenarios |
| Reminder read confirmation | View task marks project reminders as read; subsequent reminder list is empty | 1 end-to-end UI/API scenario |
| Completed-task exclusion | Done tasks never produce member or manager reminders | 1 dedicated scenario |
| Reminder scope isolation | Member scope excludes tasks assigned to others and personal tasks; team scope rejects non-managers | 3 isolation/authorization scenarios |
| Project reminder reset | Updating project reminder time resets unread state and triggers reminders again | 1 reset scenario |

**Proactive Notification use-case coverage = (6 use cases tested / 6 identified Proactive Notification use cases) x 100 = 100%**

## Feature scenario mapping

| Scenario | Feature(s) exercised | Expected result |
|---|---|---|
| Pending-assignment reminder | Member assigned-task window | Pending task appears in `scope=self` reminders |
| To-do/on-going reminders | Member status window | Both statuses appear for the assigned member |
| Manager in-review reminder | Manager team window | In-review task appears only with `scope=team` |
| Other-member task exclusion | Member assignment isolation | A member does not receive another user's task reminder |
| Member excluded statuses | Member status filter | In-review, rework-requested, and done tasks are excluded |
| Manager excluded statuses | Manager status filter | To-do and done tasks are excluded |
| Completed task exclusion | No-reminder terminal state | Done task does not appear in either reminder scope |
| Confirm reminder read | Read-state update and UI action | View task sets project reminder state read and clears reminders |
| Non-manager team scope | Team reminder authorization | Team scope returns 403 for a member |
| Project reminder reset | Unread reminder trigger | Project reminder reset makes reminders available again |
| Personal task exclusion | Personal-task reminder filter | Personal task never creates a project reminder |

## Additional validation

- Added a backend fix and unit test ensuring member reminders exclude tasks assigned to another user.
- Existing project read state is verified through `is_read_remind`.
- Personal tasks are excluded by the reminder repository's project task query.

## Execution result

- **Date:** 2026-12-17
- **Result:** 11 passing, 0 failing
- **Database:** Microsoft SQL Server
- **Runtime:** Cypress 15.21.2 / Electron
- **Backend unit tests:** 9 passing, 4 subtests passing

## Run

Start the frontend and backend, then run:

```bash
cd e2e
npm run cypress:proactive-notification
```
