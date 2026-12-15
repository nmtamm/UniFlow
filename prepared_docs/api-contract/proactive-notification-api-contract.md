# Proactive Reminder API

This API derives project reminders from task state and project cadence. A reminder is
not a separate `[Reminder]` row. The project stores its cadence and last sweep time;
`[Project_Member].[is_read_remind]` stores whether each member has read reminders for
that project.

## Reminder windows

| Audience | Tasks included | Who receives them |
| --- | --- | --- |
| `member` (`scope=self`) | `pending-accept`, `to-do`, `on-going` | The task assignee |
| `manager` (`scope=team`) | `in-review` | Managers of the task's project |

Personal tasks are excluded. Task due dates do not determine whether a reminder is
issued; cadence is per project and uses `reminder_interval_minutes`.

## Endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/{user_id}/reminders?project_id={project_id}&scope={self\|team}` | Return unread reminders for this user in the requested project and scope. |
| POST | `/api/{user_id}/projects/{project_id}/reminders/read` | Mark this user's reminders as read for `project_id`. |

`user_id` and `project_id` are positive integer IDs. On `GET`, `project_id` is a
**required** query parameter (`422` if omitted), and `scope` is `self` or `team`
(default `self`).

## GET `/api/{user_id}/reminders`

Example:

```http
GET /api/7/reminders?project_id=12&scope=self
```

`project_id` is required (`422` if omitted). `ReminderService.list_pending` reads
`ProjectRepository.get_unread_project_ids(user_id)`: if `project_id` is not in the
user's unread projects (`is_read_remind = 0`), it returns `[]`. Otherwise it loads
tasks via `TaskRepository.get_project_tasks_for_reminders(project_id)` and filters by
audience:

- `scope=self` (`audience="member"`): excludes `done`, `in-review`, and `rework-requested`.
- `scope=team` (`audience="manager"`): excludes `done` and `rework-requested`.

The response is a JSON array of `ReminderRead` objects. An empty array means the
project has no unread reminders or no matching tasks.

## POST `/api/{user_id}/projects/{project_id}/reminders/read`

There is no request body; `project_id` is a required path parameter.

```http
POST /api/7/projects/12/reminders/read
```

Sets `is_read_remind=1` (`true`) on the requesting user's `Project_Member` row for
`project_id` via `ProjectRepository.mark_project_reminders_read`. Success returns
`204 No Content`.

## Reminder response

```json
{
  "user_id": 7,
  "project_id": 12,
  "task_id": 104,
  "audience": "member",
  "content": "\"Review prototype\" is assigned to you and waiting for your acceptance.",
  "task": {
    "id": 104,
    "title": "Review prototype",
    "description": "Check the interactive HTML draft and leave comments.",
    "status": "pending-accept",
    "assigned_time": "2026-11-28T08:00:00Z",
    "due_date": "2026-11-30T10:00:00Z"
  }
}
```

| Field | Meaning |
| --- | --- |
| `user_id`, `project_id`, `task_id` | The recipient, project and task IDs. |
| `audience` | `member` or `manager`, determined by `scope`. |
| `content` | Server-composed reminder message. (`reason`, `date`, `attempt`, `next_reminder_at`, and `delivered_to` are commented out on `ReminderRead`.) |
| `task` | Task fields needed by the web UI. `due_date` does not affect reminder eligibility. |

The current member message for `pending-accept` says that the task is assigned and
waiting for acceptance. `to-do` and `on-going` have their own activity messages;
manager reminders say that the task is waiting for review.

## Errors

Errors use FastAPI's `{"detail": "..."}` structure, except validation errors (`422`)
whose `detail` is an array.

| Status | Meaning |
| --- | --- |
| `403` | User is not a manager for the requested team/settings scope. |
| `404` | Resource not found where the route/repository performs an existence check. |
| `422` | Invalid path/query value or interval. |
| `502` | Invalid reminder backend result. |
| `503` | Database/repository unavailable. |
| `500` | Unexpected internal failure. |

## Current web behavior

The API list query is used by the web reminder query, which refetches every 30 minutes
and on window focus. Each GET may perform the due-project sweep. In the **All
Projects** view the reminder monitor card and automatic reminder modal are suppressed;
the API itself still supports all-project listing by omitting `project_id`.

The modal's **View task** action marks the current user's reminder flags as read before
it navigates. The settings controls are in
`src/frontend/src/features/notifications/ReminderSettings.tsx`.

The web client uses this API only when `VITE_PROACTIVE_API=true`; otherwise it uses the
in-memory reminder mock.

## Persistence

`[Project]` stores `reminder_interval_minutes` (default `1440`) and
`latest_reminder_time` (initialized to the current UTC time for new projects).
`[Project_Member]` stores `is_read_remind BIT NOT NULL DEFAULT 1`. A due sweep resets
the flag for every member of each due project. The live SQL queries are implemented in
[`src/backend/app/services/projects/repository.py`](../../src/backend/app/services/projects/repository.py)
(`get_unread_project_ids`, `mark_project_reminders_read`) and
[`src/backend/app/services/tasks/repository.py`](../../src/backend/app/services/tasks/repository.py)
(`get_project_tasks_for_reminders`).

The current reminder routes do not declare a verified current-user dependency.
They use the supplied `user_id` path value, so that value alone does not prove
the caller's identity.

No separate reminder-send history, `Yes`/`No` response endpoint, snooze endpoint, or
Discord/Telegram delivery is implemented in this API.
