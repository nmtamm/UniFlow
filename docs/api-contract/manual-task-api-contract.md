# Manual Task Assignment REST API

## Basis and scope

This API follows UC 2.7 in the
[Use Case Specifications](../requirements/Use_Case_Specifications.pdf) and
[`schema.sql`](../../src/backend/app/database/schema.sql).

The backend registers four routes and connects a database adapter in normal execution.
Task Board calls the create route. Task Detail still needs controls and client methods
for metadata updates and resource changes. [Task Board integration status](task-board-api-contract.md#tình-trạng-tích-hợp-task-board)

## Endpoints

All paths below include the `/api` prefix.

| Method | Path | Success |
| --- | --- | --- |
| POST | `/projects/{project_id}/tasks` | `201` with the created project task. |
| PATCH | `/tasks/{task_id}` | `200` with updated core metadata. |
| POST | `/tasks/{task_id}/resources` | `201` with the added resource association. |
| DELETE | `/tasks/{task_id}/resources/{resource_id}` | `204`, empty body. |

Path IDs and body IDs are positive SQL Server `INT` primary keys, maximum
2147483647. JSON body IDs must be integers, not strings, floats, or booleans.
Task Board uses numeric IDs obtained from project and task APIs.

## Create and assign

`POST /api/projects/{project_id}/tasks`

This endpoint supports both **`application/json`** (when only web links are provided) and **`multipart/form-data`** (when binary files are attached alongside task metadata).

### 1. JSON Request (No binary files attached)
`Content-Type: application/json`

```json
{
  "title": "Compile SAD",
  "description": "Determine architecture patterns and draw C1/C2 diagrams.",
  "due_date": "2026-11-25T23:59:00+07:00",
  "user_id": 2,
  "personal": false,
  "parent_task_id": null,
  "sprint_id": 8,
  "purpose_id": 5,
  "resources": ["https://files.example.com/spec.pdf"]
}
```

### 2. Multipart Form-Data Request (With binary files attached)
`Content-Type: multipart/form-data`

* **`title`** (text, required): Task title (mapped to `Task.title NVARCHAR(100) NOT NULL`).
* **`description`** (text, optional): Task description.
* **`due_date`** (text, required): Datetime with explicit UTC offset (`due_date >= assigned_time`).
* **`user_id`** (integer, required): Assignee ID. For personal tasks (`personal=true`), must be the authenticated user.
* **`personal`** (boolean, optional, default `false`): Differentiates between official project tasks (`false`) and personal tasks (`true`).
* **`parent_task_id`** (integer, optional): Parent task ID in the same project.
* **`sprint_id`** (integer, optional): Sprint ID in the same project.
* **`purpose_id`** (integer, optional): Purpose ID in the same project.
* **`resources`** (repeated text fields): List of external web URLs (`https://...`).
* **`files`** (repeated file fields): Binary attachment files uploaded by the user.

### Backend Execution & Backblaze B2 Storage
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

A successful PATCH returns the task response above, preserving its current state.
The response supports the actual database statuses: `pending-accept`, `to-do`,
`on-going`, `in-review`, and `done`.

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

For resource changes the integration must authorize the assigned member or the
project manager. It must enforce task access rather than allow arbitrary project
members to modify other assignees' resources. Links are never fetched by the
REST layer; embedded file upload/storage is a separate task.

## Integration gaps

`get_manual_task_service` in `manual_task_router.py` binds
`DatabaseManualTaskBackend` in normal execution. The adapter still needs a verified
actor from the authentication dependency. The current login API issues no session
token. Return `503` when the persistence service is unavailable.

Before performing writes, the integration must check the assignee's membership,
parent/sprint/purpose ownership in the same project, valid deadlines, and absence
of parent cycles. Personal tasks must use their separate authorization/workflow.

- Manager authorization uses `Project_Member` joined to `Role`.
- The adapter must supply `Task.title` and use the SQL column `Resource.url` for
  the REST field `link`. Create the task and its initial links in one transaction.
- The manual create route returns `to-do`. The current assignment notification
  trigger sends notifications for insertions in `pending-accept`. Manual
  assignment needs a notification path for its actual initial state, with one
  notification per successful creation.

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
