# Manual Task Assignment REST API

## Basis and scope

This API follows UC 2.7 in the
[Use Case Specifications](../requirements/Use_Case_Specifications.pdf) and
[`schema.sql`](../../src/database/schema.sql).

The backend registers four routes and connects a database adapter in normal execution.
Task Board calls the create route. The frontend has link add/remove clients. Task Detail still needs editing controls, a metadata client, and an API to list links with their IDs. [Task Board integration status](task-board-api-contract.md#tình-trạng-tích-hợp-task-board)

## Endpoints

All paths below include the `/api` prefix.

| Method | Path | Success |
| --- | --- | --- |
| POST | `/projects/{project_id}/tasks` | `201` with the created official or personal task under the proposed create contract. |
| PATCH | `/tasks/{task_id}?user_id={user_id}` | `200` with updated core metadata. |
| DELETE | `/api/{user_id}/projects/{project_id}/tasks/{task_id}` | `204`, empty body (Manager only, `pending-accept` official tasks). |
| GET | `/tasks/{task_id}/resources?user_id={user_id}` | `200` with `[{id, task_id, link}]`, or `[]`. |
| POST | `/tasks/{task_id}/resources?user_id={user_id}` | `201` with the added resource association. |
| DELETE | `/tasks/{task_id}/resources/{resource_id}?user_id={user_id}` | `204`, empty body. |
| POST | `/projects/{project_id}/purposes` | `201` with the created project purpose (Manager only). |
| POST | `/projects/{project_id}/sprints` | `201` with the created project sprint (Manager only). |

`user_id` identifies the caller on every write, and on reading a task's resources. It is
**client-asserted**: the backend has no authentication layer yet, so `LoginResponse` carries no
token and nothing verifies that the caller is who they claim. The role and status rules below are
therefore a usability guard, not a security boundary; they stop the wrong button, not a crafted
request. Replace this with a verified identity when authentication lands.

Path IDs and body IDs are positive SQL Server `INT` primary keys, maximum
2147483647. JSON body IDs must be integers, not strings, floats, or booleans.
Task Board uses numeric IDs obtained from project and task APIs.

## Create and assign

`POST /api/projects/{project_id}/tasks`

The current frontend sends **`application/json`** without binary files and **`multipart/form-data`** when files are attached. The payloads below are the target contract. The registered backend route currently accepts a narrower JSON schema and does not parse multipart. See [Integration gaps](#integration-gaps) for the exact mismatch.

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

JSON requires `title`, `due_date`, and `user_id`. `description` is optional. The current client sends the title as the first paragraph of `description`. Normalize that legacy representation by removing the exact title prefix when followed by a blank line, or storing an empty description when the value equals the title. Use the separate `title` field as the canonical title. Omitted relationship IDs and explicit `null` both mean no relationship. `resources` defaults to an empty array. Each URL must be HTTP(S) and contain no whitespace.

### 2. Multipart Form-Data Request (With binary files attached)
`Content-Type: multipart/form-data`

* **`title`** (text, required): Task title (mapped to `Task.title NVARCHAR(100) NOT NULL`).
* **`description`** (text, optional): Task description without a title prefix.
* **`due_date`** (text, required): Datetime with explicit UTC offset (`due_date >= assigned_time`).
* **`user_id`** (integer, required): Assignee ID. For personal tasks (`personal=true`), must be the authenticated user.
* **`personal`** (boolean, optional, default `false`): Differentiates between official project tasks (`false`) and personal tasks (`true`).
* **`parent_task_id`** (integer, optional): Parent task ID in the same project.
* **`sprint_id`** (integer, optional): Sprint ID in the same project.
* **`purpose_id`** (integer, optional): Purpose ID in the same project.
* **`resources`** (repeated text fields): List of external web URLs (`https://...`).
* **`files`** (repeated file fields): Binary attachment files uploaded by the user.

The caller must be a project Manager to create an official task, and the assignee must belong to the project. Manager and Member can create a personal task for themselves. For a personal task, take the owner from the verified session and reject a conflicting `user_id` with `403`. Validate all relationship IDs against the project before writing.

### Persistence and response
1. **Task Insertion**: Inserts into `[Task]` table with `title`, `description`, `assigned_time = GETDATE()`, `due_date`, `user_id`, `project_id`, `personal`, `parent_task_id`, `sprint_id`, `purpose_id`.
   * For personal tasks (`personal = true`), initial status is `'to-do'`.
   * For official project tasks (`personal = false`), initial status is `'pending-accept'` (which fires the database notification trigger to notify the assignee).
2. **Web Links**: Iterates through `resources` and inserts into `[Resource] ([url], [task_id])`.
3. **Binary Files**: Iterates through `files`, streams each file to the configured Backblaze B2 bucket, generates the object download URL, and inserts the URL into `[Resource] ([url], [task_id])`.
4. All database operations and file link associations occur atomically in one unified workflow.

Example response (`201`):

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
  "attachments": [
    "https://files.example.com/spec.pdf",
    "https://f000.backblazeb2.com/file/uniflow-bucket/tasks/10/arch_spec.pdf"
  ],
  "resources": [
    {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"},
    {"id": 21, "task_id": 10, "link": "https://f000.backblazeb2.com/file/uniflow-bucket/tasks/10/arch_spec.pdf"}
  ]
}
```

## Core metadata edits

`PATCH /api/tasks/10`

```json
{"description": "Updated assignment", "purpose_id": null}
```

Only the creation metadata fields except `resources` may be patched. At least
one field is required. Omitted fields remain unchanged. Explicit null may clear
`parent_task_id`, `sprint_id`, or `purpose_id`; `description`, `due_date`, and
`user_id` cannot be cleared. Status changes, personal tasks, batch dispatch, and
member acceptance/rejection use separate workflows.

The backend must apply `request.model_dump(exclude_unset=True)` to preserve this
distinction and require the target project's manager role. A non-manager core
edit must return `403`, with the Scenario 7 message:

```json
{"detail": "Only managers can modify core task details"}
```

A task that has reached `in-review` or `done` can no longer be edited: the metadata is what
the reviewer based the decision on. Both the core-metadata PATCH and the two resource writes
must return `409` for such a task. The checks run in this order, so the most specific reason
wins: schema validation (`422`), task exists (`404`), caller holds the required role (`403`),
task still open (`409`). A member editing a finished task therefore gets `403`, not `409`:

```json
{"detail": "A task in review or done can no longer be edited."}
```

`rework_requested` stays editable, since it precedes a fresh review. To change a finished
task, request rework first. Reading resources stays open at every status.

A successful PATCH returns the task response above, preserving its current state.
The response supports the actual database statuses: `pending-accept`, `to-do`,
`on-going`, `in-review`, and `done` — the last two only as a response, never as a target of
an edit.

## Resource links

`POST /api/tasks/10/resources`

```json
{"link": "https://files.example.com/spec.pdf"}
```

Response (`201`):

```json
{"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"}
```

`DELETE /api/tasks/10/resources/20` returns `204` with no content. The backend
must check that resource 20 belongs to task 10 before deleting the association.
The endpoint removes the resource link, not the underlying hosted file.

`GET /api/tasks/10/resources` returns `200` with `[{"id": 20, "task_id": 10, "link": "..."}]`,
or `[]` when the task has none. A client needs it because the board's task endpoints return
only `attachments` as bare URL strings, and removing a link requires its `id`. Reading follows
reading the task: any member of the task's project, and the assignee, may list them; anyone
else gets `403`.

A personal task is private to its owner, so these routes refuse everyone else, a project
manager included: reads return `403` and writes return `403`, while `PATCH /api/tasks/{task_id}`
returns `409` pointing at `/api/personal-tasks/{task_id}`. Project membership grants nothing
over someone's personal task.

For resource changes the integration must authorize the assigned member or the
project manager. It must enforce task access rather than allow arbitrary project
members to modify other assignees' resources. Links are never fetched by the
REST layer; embedded file upload/storage is a separate task.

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

## Delete pending official task

### `DELETE /api/{user_id}/projects/{project_id}/tasks/{task_id}`

Allows a project Manager to delete an official task that was created by mistake while it is still waiting for assignee acceptance (`pending-accept`). Personal tasks already use `DELETE /api/personal-tasks/{task_id}?user_id={user_id}`.

- **Authorization**: Requires an authenticated user matching `{user_id}` who holds the `Manager` role in `project_id` (`401` if unauthenticated, `403` for non-managers, assignees, or members outside the project).
- **Preconditions**:
  - Task `{task_id}` must exist in `project_id` (`404` otherwise).
  - Task must be an official task (`personal = 0`) currently in `pending-accept` status; return `409` (or `400`) if `personal = 1` or if the task has already been accepted (`to-do`, `on-going`, `in-review`, `done`), or if any child task references `parent_task_id = {task_id}`.
- **Persistence / FK deletion order**: Because `[Task]` foreign keys (`FK_Resource_Task`, `FK_Notification_Task`, `FK_Feedback_Task`, and `[Notification_User]`) do not define `ON DELETE CASCADE`, execute inside one database transaction:
  1. Delete `[Notification_User]` rows joined to `[Notification]` where `task_id = {task_id}`.
  2. Delete `[Notification]` rows where `task_id = {task_id}`.
  3. Delete `[Feedback]` rows where `task_id = {task_id}`. (The schema names this table
     `[Feedback]`; there is no `[Assignment_Feedback]` table.)
  4. Delete `[Resource]` rows where `task_id = {task_id}`.
  5. Delete `[Task]` where `id = {task_id}` AND `project_id = {project_id}` AND `personal = 0` AND `status = 'pending-accept'`.
- **Response**: `204 No Content` with an empty body.

## Integration gaps

`get_manual_task_service` in `manual_task_router.py` binds
`DatabaseManualTaskBackend` in normal execution. The adapter still needs a verified
actor from the authentication dependency. The current login API issues no session
token. Return `503` when the persistence service is unavailable.

- The mounted `POST /api/projects/{project_id}/tasks` only accepts a JSON `ManualTaskCreate`. Its schema requires `description`, `due_date`, and `user_id` and allows optional relationship IDs and URL resources. It rejects the frontend’s `title` and `personal` fields with `422`. The adapter still tries to read `request.title`.
- The current create response schema enforces `personal: false`, omits `title` and `attachments`, and represents links as objects in `resources`. The service forces an initial `to-do`. The target above returns the saved title and `attachments` as URLs consumed by Task Board, with `pending-accept` for an official task and `to-do` for a personal task. The frontend accepts both initial status values during migration.
- The adapter writes `Resource.link`, but the repository schema stores the URL in `Resource.url`. Fix the mapping for create and resource operations. Bind a verified actor and check project membership, relationship ownership and permissions before writes.
- Multipart parsing, upload handling and rollback cleanup for `Create task` have no registered backend implementation. The existing Discord and Telegram attachment handling is a separate ingestion path.
- Restrict all task reads by project access and require ownership to read a personal task before enabling personal creation against the backend.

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
| 413 | File or request exceeds the configured size limit. |
| 415 | Unsupported request or file media type. |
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
