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
| GET | `/api/{user_id}/reminders` | Sweep due projects and return unread reminders for this user. |
| POST | `/api/{user_id}/reminders/read` | Mark this user's reminders as read, optionally for one project. |
| GET | `/api/{user_id}/projects/{project_id}/reminder-settings` | Read project cadence. Managers only. |
| PATCH | `/api/{user_id}/projects/{project_id}/reminder-settings` | Update project cadence. Managers only. |

`user_id` and `project_id` are positive integer IDs. The reminder list accepts an
optional positive integer `project_id` query parameter and `scope=self|team` (default
`self`).

## GET `/api/{user_id}/reminders`

Example:

```http
GET /api/7/reminders?project_id=12&scope=self
```

If `project_id` is omitted, the request covers all of the user's projects. A
`scope=team` request is limited to projects managed by the user; if none match, the
API returns `403`.

Each GET performs the due-project sweep before reading reminders:

1. Select the user's projects in the requested project scope.
2. A project is due if `latest_reminder_time` is null or
   `latest_reminder_time <= current_utc_time - reminder_interval_minutes`.
3. For each due project, set **all** its `Project_Member.is_read_remind` values to
   `false`, then update that project's `latest_reminder_time` to the current UTC time.
4. Read the requesting user's projects where `is_read_remind=false` and return
   matching tasks in the requested audience window.

The sweep is request-driven; there is no separate reminder scheduler. Consequently,
the next reminder becomes due at the configured interval but is not processed until a
GET request runs the sweep.

The response is a JSON array, newest reminder date first. An empty array means there
are no matching tasks in unread projects. A manager can query only projects they
manage for `scope=team`.

## POST `/api/{user_id}/reminders/read`

There is no request body. `project_id` is an optional positive integer query parameter.

```http
POST /api/7/reminders/read?project_id=12
```

Sets `is_read_remind=true` on the requesting user's `Project_Member` row for the
specified project. If `project_id` is omitted, it marks all of that user's project
reminders as read. Success returns `204 No Content`.

The web client's **View task** action calls this endpoint without `project_id`, so it
marks reminders read across all of the user's projects before navigating to the task
board. Merely fetching or displaying the reminder modal does not mark reminders read.

## Reminder response

```json
{
  "user_id": 7,
  "project_id": 12,
  "task_id": 104,
  "audience": "member",
  "content": "\"Review prototype\" is assigned to you and waiting for your acceptance.",
  "reason": "Activity check-in",
  "date": "2026-11-28T09:00:00Z",
  "attempt": 1,
  "next_reminder_at": "2026-11-29T09:00:00Z",
  "delivered_to": ["app"],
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
| `content`, `reason` | Server-composed reminder message and reason. |
| `date` | The project's latest reminder time, falling back to task/project baseline data when unavailable. |
| `attempt` | Currently defaults to `1`; reminder-send history is not persisted by this API. |
| `next_reminder_at` | Project's `latest_reminder_time` plus its interval; baseline data is used if no latest time is available. |
| `delivered_to` | Currently defaults to `["app"]`; external delivery is not performed by this API. |
| `task` | Task fields needed by the web UI. `due_date` does not affect reminder eligibility. |

The current member message for `pending-accept` says that the task is assigned and
waiting for acceptance. `to-do` and `on-going` have their own activity messages;
manager reminders say that the task is waiting for review.

## Reminder settings

### GET / PATCH `/api/{user_id}/projects/{project_id}/reminder-settings`

GET returns the project settings, including the optional `baseline_time` used to
calculate reminder dates:

```json
{
  "interval_minutes": 1440,
  "latest_reminder_time": "2026-11-28T09:00:00Z",
  "baseline_time": "2026-11-27T08:00:00Z"
}
```

PATCH accepts and returns the settings:

```http
PATCH /api/7/projects/12/reminder-settings
Content-Type: application/json

{"interval_minutes": 90}
```

| Field | Meaning |
| --- | --- |
| `interval_minutes` | Whole minutes between project sweeps. Minimum `30`, maximum `43200` (30 days), default `1440` (one day). |
| `latest_reminder_time` | UTC time of the last due-project sweep; read-only. |
| `baseline_time` | Optional oldest task assignment time used as a fallback baseline; read-only. |

Only a manager of the project may read or update settings. A non-manager gets `403`;
out-of-range intervals get `422`.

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
the flag for every member of each due project. The live SQL implementation is in
[`src/backend/app/services/reminders/repository.py`](../../src/backend/app/services/reminders/repository.py).

The current reminder routes do not declare a verified current-user dependency.
They use the supplied `user_id` path value, so that value alone does not prove
the caller's identity.

No separate reminder-send history, `Yes`/`No` response endpoint, snooze endpoint, or
Discord/Telegram delivery is implemented in this API.
