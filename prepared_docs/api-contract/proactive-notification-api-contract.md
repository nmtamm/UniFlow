# Proactive Notification REST API

Implements the HTTP portion of use case 2.13 *Proactive Notification*: the system
tracks assigned `to-do` tasks, sends a reminder when the requested response time
passes without activity, records the assignee's answer, and moves the task from
`to-do` to `on-going` once they confirm.

Out of scope for this contract: the scheduler that decides *when* a reminder is
due, the SQL trigger that opens a `[Reminder]` row on assignment, and the bot
delivery to Discord / Telegram. Those produce and deliver the rows this API
reads; the frontend only consumes what is already stored.

## Endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/{user_id}/reminders` | List reminders still awaiting an answer. |
| POST | `/api/reminders/{reminder_id}/respond` | Record `Yes` / `No` in `[Reminder].response`. |
| POST | `/api/reminders/{reminder_id}/snooze` | Postpone the next reminder without recording an answer. |

`user_id` and `reminder_id` are the positive integer primary keys in `[User]` and
`[Reminder]`. A missing user or reminder returns `404`.

### GET `/api/{user_id}/reminders`

| Query | Default | Meaning |
| --- | --- | --- |
| `project_id` | all projects | Restrict to one project, matching the frontend's project scope. |
| `scope` | `self` | `self` returns the user's own reminders. `scope=team` returns the pending reminders of members in the projects this user manages, for the manager's read-only monitor. |

Returns a JSON array, newest first. Only rows with `response IS NULL` and no
active snooze are returned; answered reminders are history and are not listed.
A manager asking for `scope=team` in a project they do not manage gets `403`.

### POST `/api/reminders/{reminder_id}/respond`

```json
{"response": "Yes", "note": null}
```

`response` is `"Yes"` or `"No"` — the only values `CK_Reminder_Response` allows.
`note` is optional free text (the frontend sends the member's "I'm blocked"
explanation). Any other value, unknown fields, or malformed JSON return `422`.

`"Yes"` means the member confirms they are working on it: the server writes the
response and promotes the task `to-do` → `on-going` in the same transaction.
`"No"` records the answer and leaves the task alone; the scheduler then re-sends
a reminder (use case alternative flow 2).

### POST `/api/reminders/{reminder_id}/snooze`

```json
{"minutes": 30}
```

`minutes` is optional and defaults to `30`; allowed range is `5`–`1440`.
Snoozing does **not** write `response`, so the reminder stays open and is
excluded from `GET /reminders` until `snoozed_until` passes.

## Response

### Reminder

```json
{
  "id": 12,
  "user_id": 7,
  "project_id": 1,
  "task_id": 104,
  "content": "No activity detected on \"Review prototype\" since it was assigned.",
  "reason": "Inactivity check-in",
  "response": null,
  "date": "2026-11-23T09:00:00Z",
  "attempt": 2,
  "next_reminder_at": "2026-11-23T11:00:00Z",
  "snoozed_until": null,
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
| `content`, `reason`, `response`, `date` | The `[Reminder]` columns as stored. `date` is the moment this reminder was last sent. |
| `attempt` | How many times this reminder has been sent for the task. `1` is the first prompt; `>= 1 + 1` means it was re-sent after a missed or negative answer (alternative flows 1 and 2). |
| `next_reminder_at` | When the scheduler will send the next one, or `null` when none is planned. |
| `snoozed_until` | Set by the snooze endpoint; `null` otherwise. |
| `delivered_to` | Where this reminder was sent: any of `"app"`, `"discord"`, `"telegram"`. Lets the UI tell the member the bot already pinged them. |
| `task` | Enough of the task to render the prompt without a second request. `due_date` keeps its stored offset; the other timestamps are UTC. |

`GET` returns an array of these. `POST /snooze` returns the single updated
reminder. `POST /respond` returns:

```json
{
  "reminder": { "...": "the updated reminder, with response filled in" },
  "task_status": "on-going"
}
```

`task_status` is the task's status after the call, so the client never has to
guess whether the promotion happened.

## Errors

Errors use FastAPI's `{"detail": "..."}` structure, except `422` validation
errors, whose `detail` is an array.

| Status | Meaning |
| --- | --- |
| 403 | The caller may not read or answer this reminder (not the assignee, or not a manager of that project). |
| 404 | User or reminder does not exist. |
| 409 | The reminder was already answered — for example the member replied through the Discord or Telegram bot first. The client should refetch and close its prompt. |
| 422 | Invalid request body or path parameter. |
| 503 | Database unavailable. |
| 500 | Unexpected internal failure; internal details are not returned. |

A `Yes` that cannot promote the task (the task is no longer `to-do`, or the
status-progression trigger rejects the move) still records the response and
returns `200` with the task's actual `task_status`. Reminders are never deleted
by this API; answering one is what takes it out of the pending list.

## Inbox integration

Reminders also surface as cards on the Notifications screen, which reads the
existing `GET /api/{user_id}/notifications`. That payload gains two values and
one field:

| Field | Change |
| --- | --- |
| `event` | Also accepts `"reminder"` (first prompt) and `"reminder_resent"` (any later one). |
| `reminder_id` | The `[Reminder].id` the card refers to, or `null` for non-reminder cards. |

This needs the `CK_Notification_Event` check constraint in
`src/database/schema.sql` widened from `('assigned', 'resent', 'feedback_rejected')`
to include the two reminder events. Until that ships, reminders appear only in
the check-in prompt and the sidebar monitor, not in the inbox list.

## Implementation status

The routes, request validation and use-case rules live in
`src/backend/app/routers/reminder_router.py`, `app/services/reminder_services.py` and
`app/schemas/reminder.py`, covered by `src/backend/tests/test_reminder_api.py`.

Persistence is **not** implemented. `get_reminder_service()` in the router returns a
service with no backend, so all three routes answer `503 "Reminder service is not
connected."` until a repository is wired into that one function. The SQL that repository
must perform is documented method by method on the `ReminderBackend` protocol in
`app/services/reminder_services.py`.

`[Reminder]` has no column for `project_id`, `attempt`, `next_reminder_at`,
`snoozed_until` or `delivered_to`, and none for the member's `note`. Until the database
task adds them the service derives these values: `attempt` defaults to `1`,
`next_reminder_at` to `null` (and to `now + 2h` after a `No`), `delivered_to` to
`["app"]`, and `project_id` comes from the joined task. A value the repository does
supply always wins, so adding the columns needs no service change. Snoozes are held in
process memory (`SnoozeRegistry`) and are lost on restart — the one piece of behavior
that genuinely needs the column.

For manual testing before the database work lands, setting `REMINDER_DEMO_DATA=true` in
`src/backend/.env` makes the same router and service run on in-memory demo reminders
(`app/services/reminder_fixtures.py`, whose module docstring covers the setup) instead of
answering 503. Reminders are seeded per signed-in user and per project in scope, so any
account works. Answers and snoozes live in the process, reset on restart, and never reach
the database; remove the flag once the repository exists.

The inbox integration above is likewise unimplemented, as it needs the widened
`CK_Notification_Event` and a `[Notification].reminder_id` column.

## Frontend flag

The web client calls this API only when `VITE_PROACTIVE_API=true`
(`src/frontend/.env`). While the flag is off it runs an in-memory mock that
answers these exact shapes, including the `409` case, so enabling the flag
changes no UI code.

## Authorization

The current login API issues no verified session token. These routes follow the
existing backend's access model; real membership and manager checks depend on
the separate authentication integration. They must not treat a client-supplied
user ID as proof of authorization.
