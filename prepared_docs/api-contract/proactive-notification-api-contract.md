# Proactive Notification REST API

Implements the HTTP portion of use case 2.13 *Proactive Notification*: the system keeps
nudging whoever a task is currently waiting on, on a cadence the project's manager sets,
until the task leaves that person's hands.

Two reminder windows, and **neither looks at the due date** — a task is reminded about
because of *who it is waiting on*, not because it is late:

| Audience | Reminded while the task is | Stops when the task reaches |
| --- | --- | --- |
| `member` (the assignee) | `to-do`, `on-going`, `rework_requested` | `in-review` |
| `manager` (of the task's project) | `in-review` | `done` |

## A reminder is derived, not stored

The `[Reminder]` table is **gone**. A reminder is no longer a row: it is computed from the
task's status plus two columns on `[Project]`.

| Was | Now |
| --- | --- |
| `[Reminder].id` | No such id. A reminder is keyed by `task_id` + `audience` |
| `[Reminder].response` | Nowhere to store it. `Yes` promotes the task; `No` records a block note |
| One row per send, per attempt | One pending reminder per task per audience |
| Snooze one reminder | Impossible: the reminder clock is per **project**, not per task |

```sql
-- [Project]
[reminder_interval_minutes] INT NOT NULL DEFAULT 1440   -- 1 day
[latest_reminder_time]      DATETIME NULL               -- when this project last swept
```

Out of scope for this contract: the scheduler that performs the sweep and the bot delivery
to Discord / Telegram. See *Database and scheduler work* at the end.

## Endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/{user_id}/reminders` | List the reminders currently aimed at this user. |
| POST | `/api/{user_id}/reminders/{task_id}/respond` | Record the assignee's `Yes` / `No`. |
| GET | `/api/{user_id}/projects/{project_id}/reminder-settings` | Read the project's reminder cadence. |
| PATCH | `/api/{user_id}/projects/{project_id}/reminder-settings` | Change it. Manager only. |

`user_id`, `project_id` and `task_id` are positive integer primary keys. A missing user,
project or task returns `404`.

### GET `/api/{user_id}/reminders`

| Query | Default | Meaning |
| --- | --- | --- |
| `project_id` | all projects | Restrict to one project, matching the frontend's project scope. |
| `scope` | `self` | `self` returns the reminders for tasks assigned to this user. `scope=team` returns the reminders aimed at this user **as a manager**: the tasks sitting in `in-review` in the projects they manage. |

Returns a JSON array, newest-assigned first. A user asking for `scope=team` in a project
they do not manage gets `403`.

`scope=self` skips a task in `rework_requested` that already has an open rework child in
the same list, so one piece of work produces one reminder rather than two (the parent and
its rework task are assigned to the same member).

### POST `/api/{user_id}/reminders/{task_id}/respond`

```json
{"response": "Yes", "note": null}
```

Only the **assignee** answers. `response` is `"Yes"` or `"No"`; `note` is optional free
text (the member's "I'm blocked" explanation). Any other value, unknown fields, or
malformed JSON return `422`.

- `"Yes"` — the member confirms they are working on it: the task is promoted
  `to-do` → `on-going`. From `on-going` or `rework_requested` there is nothing to promote,
  and the answer still returns `200` with the task's real status.
- `"No"` — the task is left alone and the block note is recorded for the project's
  managers. The next sweep reminds again.

A **manager** reminder cannot be answered here and returns `403`: a manager clears it by
reviewing the task, which needs the `review` text that
[Review & Rework](review-and-rework-api-contract.md) requires on `in-review → done`.

### GET / PATCH `/api/{user_id}/projects/{project_id}/reminder-settings`

```json
{"interval_minutes": 1440, "latest_reminder_time": "2026-11-27T02:00:00Z"}
```

`PATCH` takes `{"interval_minutes": 90}` and returns the same object.

| Field | Notes |
| --- | --- |
| `interval_minutes` | Minutes between two reminders for this project. Whole minutes, so the cadence is minute-accurate. **Minimum 30**, maximum 43200 (30 days). Defaults to **1440 (1 day)**. Outside the range → `422`. |
| `latest_reminder_time` | UTC moment of the project's last sweep, or `null` when it has never been reminded. Read-only. |

`PATCH` by a non-manager of that project returns `403`.

## Response

### Reminder

```json
{
  "user_id": 7,
  "project_id": 1,
  "task_id": 104,
  "audience": "member",
  "content": "No activity detected on \"Review prototype\" since it was assigned.",
  "reason": "Inactivity check-in",
  "date": "2026-11-23T09:00:00Z",
  "attempt": 2,
  "next_reminder_at": "2026-11-24T09:00:00Z",
  "delivered_to": ["app", "discord"],
  "task": {
    "id": 104,
    "title": "Review prototype",
    "description": "Check the interactive HTML draft and leave comments.",
    "status": "to-do",
    "assigned_time": "2026-11-23T07:00:00Z",
    "due_date": "2026-11-25T17:00:00+07:00"
  }
}
```

| Field | Notes |
| --- | --- |
| `audience` | `"member"` or `"manager"` — which window produced this reminder, and therefore who may answer it. |
| `content`, `reason` | The reminder's message, composed by the server. |
| `date` | When this reminder was last sent, or the task's `assigned_time` when no sweep has happened yet. |
| `attempt` | How many times it has been sent. `1` is the first prompt; `> 1` means it was re-sent. |
| `next_reminder_at` | `(latest_reminder_time ?? the reminder's own last send ?? now) + interval_minutes`. A moment in the past means the next sweep is already due. |
| `delivered_to` | Where it was sent: any of `"app"`, `"discord"`, `"telegram"`. Lets the UI tell the member the bot already pinged them. |
| `task` | Enough of the task to render the prompt without a second request. `due_date` keeps its stored offset; the other timestamps are UTC. |

`POST /respond` returns:

```json
{
  "reminder": { "...": "the same reminder, with the task's status refreshed" },
  "task_status": "on-going"
}
```

`task_status` is the task's status after the call, so the client never has to guess whether
the promotion happened.

### Derived while the `[Project]` columns are missing

`attempt` and `delivered_to` have no storage at all until the scheduler exists; the service
answers `1` and `["app"]`. `interval_minutes` and `latest_reminder_time` are held in process
until the two columns ship. A value the repository does supply always wins, so adding the
columns needs no service change.

## Errors

Errors use FastAPI's `{"detail": "..."}` structure, except `422` validation errors, whose
`detail` is an array.

| Status | Meaning |
| --- | --- |
| 403 | Not the assignee; not a manager of that project; or a manager reminder sent to `/respond`. |
| 404 | User, project or task does not exist. |
| 409 | The task already moved on — for example the member replied through the Discord or Telegram bot first. The client should refetch and close its prompt. |
| 422 | Invalid request body or path parameter, including `interval_minutes` below 30. |
| 502 | Invalid reminder integration result. |
| 503 | Reminder repository is not implemented or unavailable. |
| 500 | Unexpected internal failure; internal details are not returned. |

## Task status vocabulary

This use case adds `rework_requested` to
`pending-accept` → `to-do` → `on-going` → `in-review` → `done`. It is the status of a
**parent** task while the rework task a manager asked for is still open, and it belongs to
the member's reminder window.

## Inbox integration

Reminders also surface as cards on the Notifications screen, which reads the existing
`GET /api/{user_id}/notifications`. That payload's `event` gains `"reminder"` (first
prompt), `"reminder_resent"` (any later one) and `"rework_requested"`. The card points at a
task through the `task_id` `[Notification]` already has — no `reminder_id` column is needed,
and `[Notification]` + `[Notification_User]` is where a sweep's history and per-recipient
read state live now that `[Reminder]` is gone.

## Implementation status

The routes, request validation and use-case rules live in
`src/backend/app/routers/reminder_router.py`, `app/services/reminder_services.py` and
`app/schemas/reminder.py`, covered by `src/backend/tests/test_reminder_api.py`. The project
cadence routes live in `app/routers/project_router.py`.

Persistence is **not** implemented. `get_reminder_service()` in the router returns a service
with no backend, so the routes answer `503` until a repository is wired into that one
function. The SQL that repository must perform is documented method by method on the
`ReminderBackend` protocol in `app/services/reminder_services.py`.

For manual testing before the database work lands, setting `REMINDER_DEMO_DATA=true` in
`src/backend/.env` makes the same router and service run on in-memory demo data
(`app/services/reminder_fixtures.py`) instead of answering 503. Reminders are seeded per
signed-in user and per project in scope, so any account works. Answers and cadence changes
live in the process, reset on restart, and never reach the database; remove the flag once
the repository exists.

## Database and scheduler work

Owned by the database task. Most of it **shipped** in `05aabb5` on `main`: `[Project]` has
`reminder_interval_minutes INT NOT NULL DEFAULT 1440` and `latest_reminder_time`, guarded by
`CK_Project_ReminderInterval ([reminder_interval_minutes] >= 30)`; `CK_Task_Status` accepts
`'rework_requested'`; and `[Reminder]` is dropped together with the standalone database
scripts. The API additionally caps the cadence at 43200 minutes (30 days), which the
constraint does not.

The default is **1440 (one day)**, which is the behaviour this use case asks for.
`0279146` briefly lowered it to 30; that was put back, and `prepared_docs/database/erd.mmd`
documents 1440 as well. Only a manager's own change should take a project below a day.

Still open, and both needed before the sweep can run:

1. `CK_Notification_Event` still allows only `('assigned', 'resent', 'feedback_rejected')`.
   The sweep writes `'reminder'` / `'reminder_resent'` rows, so it needs those two values —
   and `'rework_requested'` for the rework notification. Until then reminders exist only as
   the derived list this API serves, with no history and no inbox card.
2. The sweep itself, once per project whose `latest_reminder_time` is older than its
   interval: insert `[Notification]` + `[Notification_User]` rows for both windows above,
   then set `latest_reminder_time = GETDATE()`. Consequence of a per-project clock: **every
   due task in a project is reminded in the same sweep** — there is no per-member or
   per-task cadence.

### Open question: where `rework_requested` sits in the status ladder

`trg_Task_EnforceStatusProgression` ranks `rework_requested` as **5**, between `in-review`
(4) and `done` (6), so `rework_requested -> in-review` is a regression the trigger rolls
back. `trg_Task_ChainCascadeDone` then carries a parent in `rework_requested` straight to
`'done'` once its rework task is done.

That conflicts with [Review & Rework](review-and-rework-api-contract.md), where the parent
returns to `in-review` so the manager can write the final `review` before approving. One of
the two has to move:

- give `rework_requested` the **same rank 4 as `in-review`**, which makes
  `in-review <-> rework_requested` legal in both directions and leaves the manager's final
  review in place; or
- keep rank 5 and accept that a reworked parent is completed by the cascade, which means no
  `review` text is ever written for it.

Until this is settled the member's prompt still answers for a `rework_requested` task, but
the board must not offer `rework_requested -> in-review`, since the trigger rejects it.

## Frontend flag

The web client calls this API only when `VITE_PROACTIVE_API=true`
(`src/frontend/.env.local`). While the flag is off it runs an in-memory mock that answers
these exact shapes, including the `403` and `409` cases, so enabling the flag changes no UI
code.

## Authorization

The current login API issues no verified session token. These routes follow the existing
backend's access model; real membership and manager checks depend on the separate
authentication integration. They must not treat a client-supplied user ID as proof of
authorization.
