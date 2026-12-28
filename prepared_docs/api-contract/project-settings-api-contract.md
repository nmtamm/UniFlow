# Project Settings API

This contract defines the HTTP interface used by the frontend’s Project settings screen.
The frontend uses an in-memory preview while `VITE_PROJECT_SETTINGS_API=false`.
The live endpoints require a server that implements this contract.

## Endpoints

| Method | Path                                                           | Success                                 |
| ------ | -------------------------------------------------------------- | --------------------------------------- |
| GET    | `/api/{user_id}/projects/{project_id}/settings`                | `200` with the current configuration    |
| PATCH  | `/api/{user_id}/projects/{project_id}/settings`                | `200` with the full saved configuration |
| GET    | `/api/{user_id}/projects/{project_id}/members`                 | `200` with a list of members            |
| GET    | `/api/{user_id}/projects/{project_id}/platform-members`        | `200` with connected platform members   |
| POST   | `/api/{user_id}/projects/{project_id}/members`                 | `201` with the invited accounts        |
| GET    | `/api/{user_id}/projects/{project_id}/invitations`             | `200` with pending invitations         |
| DELETE | `/api/{user_id}/projects/{project_id}/members/{target_user_id}`| `204` with an empty body                |
| DELETE | `/api/{user_id}/projects/{project_id}`                         | `204` with an empty body                |

Path IDs must be integers. Sending and listing invitations require a signed Bearer
token matching the path user. Other settings endpoints read `user_id` from the URL path
rather than declaring a verified Bearer-token dependency (`ProjectService` checks
whether `user_id` manages `project_id`). A caller who does not manage the project
receives `403`. An unknown project returns `404`. Application errors return a JSON
object with a human-readable `detail` string and may include a machine-readable `code`
(note: FastAPI schema validation `422` errors currently return FastAPI's standard
`detail` array because `ProjectSettingsValidationRoute` still checks `parts[0] == "projects"`
without the leading `{user_id}` segment).

## Project settings

GET and successful PATCH responses have the same shape.

```json
{
  "project_id": 1,
  "name": "UniFlow Release",
  "platform": "Discord",
  "channel": "#general",
  "member_count": 5,
  "auto_extract_enabled": false,
  "auto_extract_interval_minutes": 60,
  "auto_summary_enabled": false,
  "auto_summary_interval_minutes": 60,
  "max_messages_per_llm_run": 200,
  "llm_cooldown_minutes": 30,
  "reminder_interval_minutes": 1440
}
```

`project_id`, `platform`, `channel` and `member_count` are read-only. The platform is
`Discord` or `Telegram`. The channel name is `null` when unavailable.

PATCH accepts only the fields being changed. An empty object returns the current
configuration. Validation is atomic. If any field fails validation, the server
returns `422` and applies no changes. An existing name in another project the
caller manages returns `409`.

| Field                           | Type    | Rule                                                                                       |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `name`                          | string  | 1–60 characters after trimming                                                             |
| `auto_extract_enabled`          | boolean | Enables scheduled task suggestions, default false                                          |
| `auto_extract_interval_minutes` | integer | At least the AI floor below, default 60                                                    |
| `auto_summary_enabled`          | boolean | Enables scheduled chat summaries, default false                                            |
| `auto_summary_interval_minutes` | integer | At least the AI floor below, default 60                                                    |
| `max_messages_per_llm_run`      | integer | 1–200 messages per extraction or summary run, default 200, whatever keys the project holds |
| `llm_cooldown_minutes`          | integer | At least the AI floor below, and no longer than the interval of an automation that is on   |
| `reminder_interval_minutes`     | integer | At least 30, default 1440 (one day)                                                        |

Intervals are stored in whole minutes up to 2,147,483,647. Turning an automation
off preserves its configuration.

### The AI floor depends on the project's own keys

The three AI intervals — `auto_extract_interval_minutes`,
`auto_summary_interval_minutes` and `llm_cooldown_minutes` — answer to a floor that
moves with the project's own provider keys (see
[project-api-key-contract.md](./project-api-key-contract.md)):

| `limits_unlocked`                              | Floor for the three AI intervals |
| ---------------------------------------------- | -------------------------------- |
| `true` (project key access allows shorter intervals) | **1 minute**                     |
| `false` (shared quota)                         | **30 minutes**                   |

The 30-minute floor exists to protect UniFlow's shared quota, so a project paying with
its own key is not held to it. `reminder_interval_minutes` keeps its 30-minute floor in
both states: a reminder sends no AI request, so no key buys the right to nag faster.
`max_messages_per_llm_run` keeps its 1–200 range in both states as well: a key of your
own buys a faster schedule, not a bigger single run.

A value under the current floor is `422` with `code: "ai_limits_locked"` when the floor
is the shared-quota one, so a client can tell "too small for anybody" from "add a key
and this becomes legal". The client applies the same floors before sending, reading
`limits_unlocked` from the keys endpoint, and treats a project whose keys it has not yet
read as locked.

The server evaluates the AI policy at the time it handles PATCH. If the project
has moved to the shared policy since the manager opened the form, an
`ai_limits_locked` response makes the frontend re-read both the key collection
and the saved settings.

### `llm_cooldown_minutes` may not exceed a running automation's interval

`llm_cooldown_minutes` is the minimum time between AI requests. A cooldown longer than
an enabled automation's interval would silently swallow that automation's runs: the
schedule comes due and the cooldown refuses it. So for each automation that is **on**,
`llm_cooldown_minutes ≤` its interval. Breaking it is `422` with
`code: "llm_cooldown_above_interval"`.

An automation that is **off** is not compared: its interval is stored but idle, and
nothing is swallowed. The rule is checked against the record **after** the patch is
applied, because one PATCH may carry the cooldown, the interval, the toggle, or any
combination.

### When the project's keys run out of quota

When the backend switches a project to shared AI limits, it resets settings that
fall outside those limits:

| Field                                                                                    | On reset                                                          |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `auto_extract_interval_minutes`, `auto_summary_interval_minutes` | **60** when the stored value is under 30; otherwise left as it is |
| `llm_cooldown_minutes` | For a stored value under 30, use the smaller of **60** and the shortest enabled automation interval after reset. Otherwise keep the stored value. |
| `max_messages_per_llm_run`                                                               | at most 200                                                       |

With both automations off, a cooldown reset is **60 minutes**. An enabled
automation at 30–59 minutes keeps its cadence and caps the cooldown reset. For
example, a 5-minute cooldown becomes 30 minutes when task suggestions run every
30 minutes.

Only a value the project may no longer hold is rewritten: a cadence the manager had set
at or above 30 minutes was legal without a key and survives untouched. The rewrite goes
to **one hour** by default, not to the 30-minute floor — the floor is the fastest still allowed, not
a sensible default to leave a project on — and not to a day, which would make the project
go quiet.

Clients re-read this endpoint once the keys endpoint reports `limits_unlocked: false`,
and the manager is told in a dialog rather than left to infer it from behaviour.

The SQL Server team owns the [database handoff](./project-byo-llm-database.md),
including retiring the legacy triggers that reset settings based on key row presence.

```http
PATCH /api/5/projects/1/settings
Content-Type: application/json

{ "auto_summary_enabled": false, "max_messages_per_llm_run": 100 }
```

Settings shared with the existing summary and reminder settings endpoints must
have consistent values. The frontend invalidates those cached reads after a save.

## Project members

GET returns members ordered by role (managers first), then by username.

```json
[
  {
    "user_id": 7,
    "username": "manager",
    "fullname": "Minh Tâm",
    "messaging_account_id": "123",
    "role": "manager"
  },
  {
    "user_id": 8,
    "username": "member",
    "fullname": null,
    "messaging_account_id": "456",
    "role": "member"
  }
]
```

The platform-members endpoint is manager-only. For Discord, it uses the project’s
configured bot to retrieve server accounts. For Telegram, it calls the Telegram
Bot API to retrieve the current group administrators; Telegram does not expose a
complete group roster. Both responses use the shape
`[{"id":"456","name":"member","roles":["Member"]}]`. The frontend excludes
messaging account IDs already returned by GET members or pending invitations. If the bot token is not
configured, the endpoint returns `503`; if Telegram cannot return the current
administrator list, it returns `502`.

POST `/api/{user_id}/projects/{project_id}/members` accepts the batch member shape:

```json
{
  "members": [
    { "username": "khang", "messaging_account_id": "123456" },
    { "username": "duy", "messaging_account_id": "789012" }
  ]
}
```

The single-member `POST` handler and `/members/batch` path are replaced by this
unified batch route. Both `username` and `messaging_account_id` are required,
trimmed, and limited to 100 characters. Each username is looked up
with exact casing (`404` if unknown), and `messaging_account_id` is the member's
account identifier on the project's Discord server or Telegram group. The list must
contain at least one member. Existing memberships and pending invitations for
either account return `409`. Any invalid or duplicate selection rolls back the
entire batch. The response returns `201` with the invited accounts in the member
shape. GET members and member_count include active members only. The recipient
gets the `member` role on acceptance. See [Project invitations](project-invitations.md).

DELETE returns `404` if the target is not in the project and `409` for a target
with role `manager`. Otherwise it removes the `[Project_Member]` row and returns
`204` (associated task cleanup/cascade is handled at the database level if configured).

## Deleting a project

DELETE `/api/{user_id}/projects/{project_id}` removes the project itself. Only a manager of the
project may call it; anyone else receives `403` and an unknown project `404`.

The server deletes, in one transaction: the project row, every membership, every task
in the project and its attachments, the project's sprints, reviews, stored chat
summaries, reminder settings and notifications, and the stored messages read from the
connected channel. Nothing is retained for the project after the call. The connected
Discord server or Telegram group is not changed; UniFlow only stops reading it.

The response is `204` with an empty body. `409` is returned when the project cannot be
deleted yet, with a `detail` explaining why; the frontend shows that sentence as-is.
After a `204` the frontend resets the active project scope, because the deleted project
can no longer be the selected one.

<!--
Previous version from Git (63dccd4).

# Project Settings API

This contract defines the HTTP interface used by the frontend’s Project settings screen.
The frontend uses an in-memory preview while `VITE_PROJECT_SETTINGS_API=false`.
The live endpoints require a server that implements this contract.

## Endpoints

| Method | Path                                           | Success                                 |
| ------ | ---------------------------------------------- | --------------------------------------- |
| GET    | `/api/projects/{project_id}/settings`          | `200` with the current configuration    |
| PATCH  | `/api/projects/{project_id}/settings`          | `200` with the full saved configuration |
| GET    | `/api/projects/{project_id}/members`           | `200` with a list of members            |
| GET    | `/api/projects/{project_id}/platform-members`  | `200` with connected platform members   |
| POST   | `/api/projects/{project_id}/members`           | `201` with the member just added        |
| POST   | `/api/projects/{project_id}/members/batch`     | `201` with the members just added       |
| DELETE | `/api/projects/{project_id}/members/{user_id}` | `204` with an empty body                |
| DELETE | `/api/projects/{project_id}`                   | `204` with an empty body                |

Path IDs must be positive integers. All endpoints require an
`Authorization: Bearer <token>` header. The server derives the caller from the token.
A missing or invalid token returns `401`. A caller who does not manage the project
receives `403`. An unknown project returns `404`. Errors return a JSON object with a
human-readable `detail` string and may include a machine-readable `code`.

## Project settings

GET and successful PATCH responses have the same shape.

```json
{
  "project_id": 1,
  "name": "UniFlow Release",
  "platform": "Discord",
  "channel": "#general",
  "member_count": 5,
  "auto_extract_enabled": false,
  "auto_extract_interval_minutes": 60,
  "auto_summary_enabled": false,
  "auto_summary_interval_minutes": 60,
  "max_messages_per_llm_run": 200,
  "llm_cooldown_minutes": 30,
  "reminder_interval_minutes": 1440
}
```

`project_id`, `platform`, `channel` and `member_count` are read-only. The platform is
`Discord` or `Telegram`. The channel name is `null` when unavailable.

PATCH accepts only the fields being changed. An empty object returns the current
configuration. Validation is atomic. If any field fails validation, the server
returns `422` and applies no changes. An existing name in another project the
caller manages returns `409`.

| Field                           | Type    | Rule                                                                                       |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `name`                          | string  | 1–60 characters after trimming                                                             |
| `auto_extract_enabled`          | boolean | Enables scheduled task suggestions, default false                                          |
| `auto_extract_interval_minutes` | integer | At least the AI floor below, default 60                                                    |
| `auto_summary_enabled`          | boolean | Enables scheduled chat summaries, default false                                            |
| `auto_summary_interval_minutes` | integer | At least the AI floor below, default 60                                                    |
| `max_messages_per_llm_run`      | integer | 1–200 messages per extraction or summary run, default 200, whatever keys the project holds |
| `llm_cooldown_minutes`          | integer | At least the AI floor below, and no longer than the interval of an automation that is on   |
| `reminder_interval_minutes`     | integer | At least 30, default 1440 (one day)                                                        |

Intervals are stored in whole minutes up to 2,147,483,647. Turning an automation
off preserves its configuration.

### The AI floor depends on the project's own keys

The three AI intervals — `auto_extract_interval_minutes`,
`auto_summary_interval_minutes` and `llm_cooldown_minutes` — answer to a floor that
moves with the project's own provider keys (see
[project-api-key-contract.md](./project-api-key-contract.md)):

| `limits_unlocked`                              | Floor for the three AI intervals |
| ---------------------------------------------- | -------------------------------- |
| `true` (one of the project's keys is `active`) | **1 minute**                     |
| `false` (shared quota)                         | **30 minutes**                   |

The 30-minute floor exists to protect UniFlow's shared quota, so a project paying with
its own key is not held to it. `reminder_interval_minutes` keeps its 30-minute floor in
both states: a reminder sends no AI request, so no key buys the right to nag faster.
`max_messages_per_llm_run` keeps its 1–200 range in both states as well: a key of your
own buys a faster schedule, not a bigger single run.

A value under the current floor is `422` with `code: "ai_limits_locked"` when the floor
is the shared-quota one, so a client can tell "too small for anybody" from "add a key
and this becomes legal". The client applies the same floors before sending, reading
`limits_unlocked` from the keys endpoint, and treats a project whose keys it has not yet
read as locked.

### `llm_cooldown_minutes` may not exceed a running automation's interval

`llm_cooldown_minutes` is the minimum time between AI requests. A cooldown longer than
an enabled automation's interval would silently swallow that automation's runs: the
schedule comes due and the cooldown refuses it. So for each automation that is **on**,
`llm_cooldown_minutes ≤` its interval. Breaking it is `422` with
`code: "llm_cooldown_above_interval"`.

An automation that is **off** is not compared: its interval is stored but idle, and
nothing is swallowed. The rule is checked against the record **after** the patch is
applied, because one PATCH may carry the cooldown, the interval, the toggle, or any
combination.

### When the project's keys run out of quota

The moment no key of its own has quota left, the server resets this project's AI limits
to what a project on shared quota may hold:

| Field                                                                                    | On reset                                                          |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `llm_cooldown_minutes`, `auto_extract_interval_minutes`, `auto_summary_interval_minutes` | **60** when the stored value is under 30; otherwise left as it is |
| `max_messages_per_llm_run`                                                               | at most 200                                                       |

Only a value the project may no longer hold is rewritten: a cadence the manager had set
at or above 30 minutes was legal without a key and survives untouched. The rewrite goes
to **one hour**, not to the 30-minute floor — the floor is the fastest still allowed, not
a sensible default to leave a project on — and not to a day, which would make the project
go quiet.

Clients re-read this endpoint once the keys endpoint reports `limits_unlocked: false`,
and the manager is told in a dialog rather than left to infer it from behaviour.

**Known gap for the backend/DB side.** `trg_Project_EnforceNoApiKeyDefaults` in
`src/database/trigger.sql` currently writes 1440 for an interval under 30 and 30 for the
cooldown, and it fires only when the project holds no key rows at all. Both differ from
this contract; see the note in
[project-api-key-contract.md](./project-api-key-contract.md).

```http
PATCH /api/projects/1/settings
Content-Type: application/json

{ "auto_summary_enabled": false, "max_messages_per_llm_run": 100 }
```

Settings shared with the existing summary and reminder settings endpoints must
have consistent values. The frontend invalidates those cached reads after a save.

## Project members

GET returns members ordered by role (managers first), then by username.

```json
[
  {
    "user_id": 7,
    "username": "manager",
    "fullname": "Minh Tâm",
    "messaging_account_id": "123",
    "role": "manager"
  },
  {
    "user_id": 8,
    "username": "member",
    "fullname": null,
    "messaging_account_id": "456",
    "role": "member"
  }
]
```

The platform-members endpoint is manager-only. For Discord, it uses the project’s
configured bot to retrieve server accounts. For Telegram, it calls the Telegram
Bot API to retrieve the current group administrators; Telegram does not expose a
complete group roster. Both responses use the shape
`[{"id":"456","name":"member","roles":["Member"]}]`. The frontend excludes
messaging account IDs already returned by GET members. If the bot token is not
configured, the endpoint returns `503`; if Telegram cannot return the current
administrator list, it returns `502`.

POST accepts `{"username":"khang","messaging_account_id":"123456"}`.
Both values are required, trimmed, and limited to 100 characters. The username is
looked up exactly and case-insensitively. The messaging account ID is the member's
account identifier on the project's Discord server or Telegram group. The response
uses the same member shape with `role: "member"`. An unknown username returns
`404`, existing membership returns `409`, and an invalid username or messaging
account ID returns `422`.

The batch endpoint accepts the same pair of fields for each selected account:

```json
{
  "members": [
    { "username": "khang", "messaging_account_id": "123456" },
    { "username": "duy", "messaging_account_id": "789012" }
  ]
}
```

The list must contain at least one member. All usernames are resolved and checked
before any membership is written; any invalid or duplicate selection rolls back the
entire batch. Added accounts receive the `member` project role.

DELETE returns `404` if the target is not in the project and `409` for a target
with role `manager`. Otherwise it removes the membership and permanently deletes
all tasks assigned to that member in the project, regardless of status. If a
remaining task was parented to a deleted task, it is retained as a top-level task.
The operation returns `204`.

## Deleting a project

DELETE `/api/projects/{project_id}` removes the project itself. Only a manager of the
project may call it; anyone else receives `403` and an unknown project `404`.

The server deletes, in one transaction: the project row, every membership, every task
in the project and its attachments, the project's sprints, reviews, stored chat
summaries, reminder settings and notifications, and the stored messages read from the
connected channel. Nothing is retained for the project after the call. The connected
Discord server or Telegram group is not changed; UniFlow only stops reading it.

The response is `204` with an empty body. `409` is returned when the project cannot be
deleted yet, with a `detail` explaining why; the frontend shows that sentence as-is.
After a `204` the frontend resets the active project scope, because the deleted project
can no longer be the selected one.
-->
