# Manual Task Assignment REST API

## Basis and scope

This unified API covers official task assignment (UC 2.7) and personal task
management, following the
[Use Case Specifications](../requirements/Use_Case_Specifications.pdf) and
[`schema.sql`](../../src/database/schema.sql).

Both task types use the same routes. Personal tasks remain private to their owner;
project task listing filters personal tasks to that owner.

## Endpoints

All paths below include the `/api` prefix.

| Method | Path | Success |
| --- | --- | --- |
| POST | `/projects/{project_id}/tasks` | `201` with the created official, personal, or rework task. |
| PATCH | `/tasks/{task_id}?user_id={user_id}` | `200` with updated core metadata. |
| DELETE | `/{user_id}/projects/{project_id}/tasks/{task_id}` | `204` for an owner-owned personal task or a Manager's pending official task. |
| GET | `/tasks/{task_id}/resources?user_id={user_id}` | `200` with `[{id, task_id, link}]`, or `[]`. |
| POST | `/tasks/{task_id}/resources?user_id={user_id}` | `201` with the added resource association. |
| DELETE | `/tasks/{task_id}/resources/{resource_id}?user_id={user_id}` | `204`, empty body. |
| POST | `/projects/{project_id}/purposes` | `201` with the created project purpose (Manager only). |
| POST | `/projects/{project_id}/sprints` | `201` with the created project sprint (Manager only). |

The authenticated user comes from the Bearer token. Any `user_id` path or query parameter
must match that identity; a mismatch is rejected. Personal tasks can be created only for
the authenticated owner, and project-task creation requires a project Manager.

Path IDs and body IDs are positive SQL Server `INT` primary keys, maximum
2147483647. JSON body IDs must be integers, not strings, floats, or booleans.
Task Board uses numeric IDs obtained from project and task APIs.

## Create and assign

`POST /api/projects/{project_id}/tasks`

The frontend sends **`application/json`** without binary files and
**`multipart/form-data`** when files are attached. Both formats support official
and personal tasks.

### 1. JSON Request (No binary files attached)
`Content-Type: application/json`

```json
{
  "title": "Compile SAD",
  "description": "Compile SAD\n\nDetermine architecture patterns and draw C1/C2 diagrams.",
  "due_date": "2026-11-25T23:59:00+07:00",
  "user_id": 2,
  "personal": false,
  "parent_task_id": null,
  "sprint_id": 8,
  "purpose_id": 5,
  "resources": ["https://files.example.com/spec.pdf"]
}
```

JSON requires `due_date` and `user_id`. Personal tasks require `title` and allow
an omitted `description`; official tasks require a non-empty `description`.
`title` is optional for official tasks and, if omitted, is derived from the first
description line. Omitted relationship IDs and explicit `null` both mean no
relationship. `resources` and `is_rework` default to an empty array and `false`.
Each resource URL must be HTTP(S) and contain no whitespace. A rework task also
requires `parent_task_id`, must be a project task, and requires a non-empty
description.

### 2. Multipart Form-Data Request (With binary files attached)
`Content-Type: multipart/form-data`

* **`title`** (text): Task title, required for personal tasks; official tasks may derive it from `description`.
* **`description`** (text, optional for personal tasks; required for official tasks): Task description without a title prefix.
* **`due_date`** (text, required): Datetime with explicit UTC offset (`due_date >= assigned_time`).
* **`user_id`** (integer, required): Assignee ID. For personal tasks (`personal=true`), must be the authenticated user.
* **`personal`** (boolean, optional, default `false`): Differentiates between official project tasks (`false`) and personal tasks (`true`).
* **`is_rework`** (boolean, optional, default `false`): Creates a rework child when `true`; requires `parent_task_id`.
* **`parent_task_id`** (integer, optional): Parent task ID in the same project.
* **`sprint_id`** (integer, optional): Sprint ID in the same project.
* **`purpose_id`** (integer, optional): Purpose ID in the same project.
* **`resources`** (repeated text fields): List of external web URLs (`https://...`).
* **`files`** (repeated file fields): Binary files uploaded to Backblaze during task creation.

For multipart requests, when an official task omits `description`, the router
uses `title` as its description. This fallback is specific to multipart input;
JSON official-task requests must include a nonblank description.

The caller must be a project Manager to create an official or rework task, and the assignee must belong to the project. A member or manager can create a personal task for themselves. The service compares the personal task's `user_id` with the verified caller and rejects a mismatch with `403`. Validate all relationship IDs against the project before writing.

### Persistence and response
1. **Task Insertion**: Inserts into `[Task]` table with `title`, `description`, `assigned_time = GETDATE()`, `due_date`, `user_id`, `project_id`, `personal`, `parent_task_id`, `sprint_id`, `purpose_id`.
   * For personal tasks and rework tasks, initial status is `'to-do'`.
   * For official project tasks (`personal = false`), initial status is `'pending-accept'` (which fires the database notification trigger to notify the assignee).
2. **Web Links**: Iterates through `resources` and inserts into `[Resource] ([url], [task_id])`.
3. **Binary Files**: Iterates through `files`, streams each file to the configured Backblaze B2 bucket, generates the object download URL, and inserts the URL into `[Resource] ([url], [task_id])`.
4. Database writes use a transaction. Backblaze uploads are not part of that
   transaction and cannot be rolled back, so a later database rollback may
   leave an unreferenced object in storage.

Example response (`201`); task creation returns resource objects under `resources`.
It does not return the Task Board's `attachments` URL array:

```json
{
  "id": 10,
  "project_id": 1,
  "title": "Compile SAD",
  "description": "Determine architecture patterns and draw C1/C2 diagrams.",
  "assigned_time": "2026-11-22T12:00:00Z",
  "due_date": "2026-11-25T23:59:00+07:00",
  "user_id": 2,
  "status": "pending-accept",
  "personal": false,
  "parent_task_id": null,
  "sprint_id": 8,
  "purpose_id": 5,
  "resources": [
    {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"},
    {"id": 21, "task_id": 10, "link": "https://f000.backblazeb2.com/file/uniflow-bucket/tasks/10/arch_spec.pdf"}
  ]
}
```

## Core metadata edits

`PATCH /api/tasks/10?user_id=2`

```json
{"description": "Updated assignment", "purpose_id": null}
```

Only task metadata may be patched; resources use their dedicated endpoints. At
least one field is required. Omitted fields remain unchanged. Explicit null may
clear `description` on a personal task, or clear `parent_task_id`, `sprint_id`,
or `purpose_id`; `title`, `due_date`, and `user_id` cannot be cleared. The
authenticated owner may edit a personal task. Project-task metadata remains
Manager-only and is locked once the task reaches `in-review` or `done`. Status
changes use the task status workflow.

The `user_id` query parameter is required and must match the verified caller.
The backend applies `request.model_dump(exclude_unset=True)` to preserve this
distinction. For official tasks, require the target project's Manager role. A
non-manager official-task edit must return `403`, with the Scenario 7 message:

```json
{"detail": "Only managers can modify core task details"}
```

A project task that has reached `in-review` or `done` can no longer have its core
metadata edited. Resource additions/removals are also locked for tasks in those
statuses. For core metadata the checks run in this order: schema validation
(`422`), task exists (`404`), caller role (`403`), then task status (`409`). A
member editing a project task therefore gets `403` before the status check:

```json
{"detail": "A task in review or done can no longer be edited."}
```

`rework-requested` stays editable, since it precedes a fresh review. To change a
finished official task, request rework first. The personal-task owner may edit
their own task metadata through this same endpoint, including after completion.
Reading resources stays open at every status.

A successful PATCH returns the task response above, preserving its current state.
The response supports `pending-accept`, `to-do`, `on-going`, `in-review`,
`rework-requested`, and `done`. Status is not editable through this metadata route.

## Resource links

`POST /api/tasks/10/resources?user_id=2`

```json
{"link": "https://files.example.com/spec.pdf"}
```

Response (`201`):

```json
{"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"}
```

`DELETE /api/tasks/10/resources/20?user_id=2` returns `204` with no content. The backend
must check that resource 20 belongs to task 10 before deleting the association.
The endpoint removes the resource link, not the underlying hosted file.

`GET /api/tasks/10/resources?user_id=2` returns `200` with `[{"id": 20, "task_id": 10, "link": "..."}]`,
or `[]` when the task has none. A client needs it because the board's task endpoints return
only `attachments` as bare URL strings, and removing a link requires its `id`. Reading follows
reading the task: any member of the task's project, and the assignee, may list them; anyone
else gets `403`.

A personal task is private to its owner, so these routes refuse everyone else, a project
manager included: reads and writes return `403`. Project membership grants nothing
over someone's personal task. The authenticated identity must match the supplied
`user_id`.

For resource changes the service authorizes the assigned member or the project
manager. Resource reads are allowed to project members and the assignee; a
personal task's resources are private to its owner. Links are never fetched by
the REST layer. Binary upload is supported only during task creation; there are
no dedicated attachment upload, download, or delete routes.

Note the stored column is `[Resource].[url]` while this contract's field is `link`; the
repository maps between them. A stored URL may be a Backblaze presigned link that expires
after seven days, and no route re-signs one, so an old attachment can stop resolving.

## Purposes and sprints (Manager setup)

Project Managers may create a new purpose or sprint inline from the task creation flow (`+ New purpose` / `+ New sprint`). Non-managers are not permitted to create purposes or sprints and must receive `403`.

### Create purpose

`POST /api/projects/{project_id}/purposes`

```json
{"description": "Architecture & System Design"}
```

- Requires an authenticated project Manager for `project_id`; non-managers receive `403`.
- `description` is required and must be a non-empty string after trimming (`422` if missing or blank).
- Inserts into `[Purpose] ([description], [project_id])` and returns `201`:

```json
{
  "id": 5,
  "project_id": 1,
  "description": "Architecture & System Design"
}
```

### Create sprint

`POST /api/projects/{project_id}/sprints`

```json
{
  "name": "Sprint 4",
  "description": "API integration and QA",
  "start_date": "2026-11-28",
  "end_date": "2026-12-05"
}
```

- Requires an authenticated project Manager for `project_id`; non-managers receive `403`.
- `name` is required (`1..100` chars, `NVARCHAR(100) NOT NULL`). `description` is optional (`null` or string).
- `start_date` and `end_date` are required (`YYYY-MM-DD` or ISO datetime). Must satisfy `end_date >= start_date` (`CK_Sprint_Dates`); otherwise return `400` or `422`.
- Inserts into `[Sprint] ([name], [description], [start_date], [end_date], [project_id])` and returns `201`:

```json
{
  "id": 8,
  "project_id": 1,
  "name": "Sprint 4",
  "description": "API integration and QA",
  "start_date": "2026-11-28T00:00:00Z",
  "end_date": "2026-12-05T00:00:00Z"
}
```

## Delete a task

### `DELETE /api/{user_id}/projects/{project_id}/tasks/{task_id}`

This is the single delete route for official and personal tasks:

- **Personal task**: The authenticated owner may delete their personal task in any status.
- **Official task**: A project Manager may delete an official task created by mistake while it is still waiting for assignee acceptance (`pending-accept`).
- **Authorization**: Requires an authenticated user matching `{user_id}`. Project membership alone grants no access to another member's personal task.
- **Preconditions**:
  - Task `{task_id}` must exist in `project_id` (`404` otherwise).
  - Official task must be in `pending-accept`; return `409` if it has already been accepted or has children.
  - Personal task must belong to the authenticated user; return `409` if it has child tasks.
- **Persistence / FK deletion order**: Because `[Task]` foreign keys (`FK_Resource_Task`, `FK_Notification_Task`, `FK_Feedback_Task`, and `[Notification_User]`) do not define `ON DELETE CASCADE`, execute inside one database transaction:
  1. Delete `[Notification_User]` rows joined to `[Notification]` where `task_id = {task_id}`.
  2. Delete `[Notification]` rows where `task_id = {task_id}`.
  3. Delete `[Feedback]` rows where `task_id = {task_id}`. (The schema names this table
     `[Feedback]`; there is no `[Assignment_Feedback]` table.)
  4. Delete `[Resource]` rows where `task_id = {task_id}`.
  5. Delete `[Task]` where `id = {task_id}` AND `project_id = {project_id}` AND `personal = 0` AND `status = 'pending-accept'`.
- For a personal task, apply the same dependent-row cleanup, then delete only where
  `id = {task_id}`, `project_id = {project_id}`, `personal = 1`, and `user_id = {user_id}`.
- **Response**: `204 No Content` with an empty body.

The former `/api/projects/{project_id}/personal-tasks` and
`/api/personal-tasks/{task_id}` routes have been removed. Create personal tasks through
`POST /api/projects/{project_id}/tasks` with `personal: true`; list them through the
project-task endpoint, which returns only personal tasks owned by the requested user.

When metadata changes `user_id`, the current persistence code verifies that the
user exists but does not check project membership. Creation does check that the
assignee belongs to the project.

## Integration gaps

The same backend now handles personal and official task creation, metadata edits,
resource links, and deletion. The API validates the authenticated caller, enforces
personal-task ownership, validates project relationships, and filters personal tasks
from project reads for everyone except their owner. Task status changes continue
through the existing status workflow. The former personal-task routes and their
separate repository/service/schema have been removed.

The HTTP service validates integration results, including creation project and
assignee IDs, the initial task state, valid timestamps, resource/task associations,
and update task identity. Invalid integration output returns `502`; validation
does not undo an integration's writes, so the backend owns transaction correctness.

## Errors and tests

| Status | Meaning |
| --- | --- |
| 400 | Invalid assignment, deadline, or related project entity. |
| 401 | Authentication required. |
| 403 | Insufficient core-edit or resource permissions. |
| 404 | Project, task, or matching resource association not found. |
| 409 | Conflicting task update. |
| 422 | Invalid request body or path IDs. |
| 502 | Assignment integration returned an invalid result. |
| 503 | Integration/database unavailable or not connected. |
| 500 | Unexpected error; internal details are hidden. |

Raise `ManualTaskError(status_code, detail)` for known integration failures, with
a safe message. Errors use `{"detail": "..."}`, except FastAPI's `422` validation
arrays. DELETE errors return error JSON rather than a misleading empty `204`.

From `src/backend`, run `python -m unittest discover -s tests -v` after installing
`requirements-dev.txt`. Tests use backend doubles; no live database,
authentication provider, notification service, or file store is contacted.
