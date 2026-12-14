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

| Method | Path                                                                       | Success                                                                                         |
| ------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| POST   | `/{user_id}/projects/{project_id}/tasks`                                   | 200 with the created task (`TaskResponse`).                                                     |
| PATCH  | `/{user_id}/projects/{project_id}/tasks/{task_id}`                         | 200 with the updated task.                                                                      |
| DELETE | `/{user_id}/projects/{project_id}/tasks/{task_id}`                         | 204, empty body.                                                                                |
| GET    | `/{user_id}/projects/{project_id}/tasks/{task_id}/resources`               | 200 with a list of resource associations.                                                       |
| POST   | `/{user_id}/projects/{project_id}/tasks/{task_id}/resources`               | 201 with the created resource association(s); JSON for a link, `multipart/form-data` for files. |
| DELETE | `/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}` | 204, empty body.                                                                                |
| POST   | `/{user_id}/projects/{project_id}/purposes`                                | 201 with the created project purpose (Manager only).                                            |
| POST   | `/{user_id}/projects/{project_id}/sprints`                                 | 201 with the created project sprint (Manager only).                                             |

Task-related endpoints use integer path IDs.

`PATCH`, `DELETE`, and the resource routes verify `{user_id}` against the Bearer
token identity (`403` on mismatch). `POST /{user_id}/projects/{project_id}/tasks`
and the organize routes (`purposes`, `sprints`) currently read `user_id` from the
path without a Bearer-token dependency.

Project and task authorization is enforced by the service layer. Personal tasks can
be created only for `actor_user_id == request.user_id`, and project-task creation
requires a project Manager.

Path IDs and body IDs are positive SQL Server `INT` primary keys, maximum
2147483647. JSON body IDs must be integers, not strings, floats, or booleans.
Task Board uses numeric IDs obtained from project and task APIs.

## Create and assign

`POST /api/{user_id}/projects/{project_id}/tasks`

The endpoint accepts `multipart/form-data`. Task metadata is provided as a JSON-serialized string in the `task` field. Binary attachments are provided through the optional `files` field.

### Request format

`Content-Type: multipart/form-data`

**1. `task` (text, required)**

A JSON-serialized task object validated against `TaskCreate`.

Example task JSON:

```json
{
  "title": "Compile SAD",
  "description": "Determine architecture patterns and draw C1/C2 diagrams.",
  "due_date": "2026-11-25T23:59:00+07:00",
  "user_id": 2,
  "personal": false,
  "is_rework": false,
  "parent_task_id": null,
  "sprint_id": 8,
  "purpose_id": 5,
  "resources": ["https://files.example.com/spec.pdf"]
}
```

The example illustrates the task metadata structure; the accepted fields and validation rules must follow `TaskCreate` (`extra="forbid"`).

**2. `files` (file, optional, repeated)**

Binary files attached to the task. Multiple files can be submitted using repeated `files` form fields.

### Example multipart request

| Field   | Type | Value                       |
| ------- | ---- | --------------------------- |
| `task`  | Text | JSON-serialized `TaskCreate` |
| `files` | File | `architecture.pdf`          |
| `files` | File | `diagram.png`               |

The router performs the following operations:

1. Parses the `task` string using `TaskCreate.model_validate_json()`.
2. Returns `422 Unprocessable Entity` if the JSON does not satisfy the schema.
3. Calls `TaskService().create()` with `project_id`, `actor_user_id=user_id`, `request=task_data`, and `files=files or []`.
4. Returns the created task using `TaskResponse` with HTTP `200 OK`.

### Persistence and response

The service is responsible for:
- Creating the task in the database.
- Handling personal and official task assignment rules.
- Processing the task's resource associations.
- Uploading binary files to the configured file-storage service.
- Maintaining database transaction consistency.

The endpoint returns a `TaskResponse` object rather than the previous `TaskResponse` contract.

Example response (`200`):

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
  "resources": [],
  "review": null
}
```

The exact response fields depend on the current `TaskResponse` schema.


## Core metadata edits

`PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}`

The endpoint updates task metadata using a `TaskUpdate` JSON request body.

Example request:

```json
{
  "description": "Updated assignment",
  "purpose_id": null
}
```

### Request rules

- `user_id` is a required path parameter and must match the authenticated user.
- `project_id` is a required path parameter identifying the project containing the task.
- `task_id` is a required path parameter identifying the task.
- The request body must satisfy the `TaskUpdate` schema.
- At least one field should be supplied for an update.
- Omitted fields remain unchanged.
- Explicit `null` can clear fields when permitted by the schema and service.
- Resource modifications must use their dedicated endpoints.
- Task status changes must use the existing task status workflow.

### Authorization

The router verifies that `user_id` matches the authenticated identity. A mismatch returns:

```json
{
  "detail": "user_id must match the authenticated user."
}
```

The service handles task ownership, project membership, Manager permissions, and task editability.

Personal tasks can be edited by their owner. Official project-task metadata modifications remain subject to Manager authorization.

### Response

A successful PATCH returns HTTP `200 OK` with the updated `TaskResponse`.

The response preserves the current task status. This endpoint is for metadata updates, not status transitions.


## Resource links

Resource associations are managed through dedicated endpoints. All resource endpoints require the authenticated user's ID and the associated project ID in their paths.

### List task resources

`GET /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources`

Returns HTTP `200 OK` with a list of resource associations.

Example response:

```json
[
  {
    "id": 20,
    "task_id": 10,
    "link": "https://files.example.com/spec.pdf"
  }
]
```

Returns `[]` when the task has no resources.

### Add a resource link or file

`POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources`

Request body:

```json
{
  "link": "https://files.example.com/spec.pdf"
}
```

The request body must satisfy the `ResourceCreate` schema.

Returns HTTP `201 Created`:

```json
{
  "id": 20,
  "task_id": 10,
  "link": "https://files.example.com/spec.pdf"
}
```

This endpoint creates a resource association from a link the person pasted.

#### Attaching files to a saved task

The same route also takes `multipart/form-data`, so a task's attachments can be changed after
it was created, exactly as they are set while creating it:

| Part    | Repeats | Content                                   |
| ------- | ------- | ----------------------------------------- |
| `files` | yes     | One binary file per part, as on creation. |

No `task` part and no `link` field: the task is already identified by the path, and the
browser cannot know a stored object key, which is why a file cannot be turned into a link
client-side and posted as one.

The server uploads each file to Backblaze B2 and creates one resource association per file,
storing the object key as described under *Authorization and validation* below.

Returns HTTP `201 Created` with the created associations, in the order the files were sent:

```json
[
  {
    "id": 21,
    "task_id": 10,
    "link": "tasks/9f1c3ae84b7d4f0e9c2b5d7a1e4f8c30_spec.pdf"
  }
]
```

The multipart form always answers with a list, one entry per file; the typed client also
accepts a single object, so an older server that answers that way still works.

The same authorization and editability rules as the JSON form apply: the assignee or a
Manager, and never once the task is `in-review` or `done`. A `multipart/form-data` body that
carries no usable `files` part is `422`, and a part with no filename — what a browser sends
for a file input nobody touched — is skipped rather than stored. Files are uploaded before
anything is written, so a storage failure is `502` and leaves the task's resources exactly as
they were; a failed Save can be retried with the same files.

### Remove a resource association

`DELETE /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}`

Returns HTTP `204 No Content` with an empty response body.

The backend must verify that the resource association belongs to the specified task before deleting it.

Removing an association does not necessarily delete the underlying hosted file.

### Authorization and validation

For all resource endpoints:

- `user_id` must match the authenticated user.
- The task must belong to the specified project.
- Resource ownership and project permissions are checked by the service.
- Personal task resources are private to their owner.
- Resource reads are permitted according to the task's access permissions.
- Resource modifications are subject to the assigned-member or Manager authorization rules implemented by the service.
- Resource changes must respect task editability restrictions.

The database stores resource URLs in `[Resource].[url]`, while the API exposes them as `link`.

A link someone pasted is stored verbatim. A **file** uploaded with the task is stored as its
Backblaze B2 **object key**, not as a URL: `tasks/<uuid-hex>_<filename>` — whitespace in the
filename is replaced with `_`, because a resource link may not contain any, and the whole key
is capped at 255 characters with the extension kept. The key is signed into a presigned URL
valid for seven days **each time it is read** (`list_resources`, and the `attachments` of a
task read), so a link handed to a client can expire but the stored value never does, and the
next read produces a fresh one.

## Purposes and sprints (Manager setup)

Project Managers may create a new purpose or sprint inline from the task creation flow (`+ New purpose` / `+ New sprint`). Non-managers are not permitted to create purposes or sprints and must receive `403`.

### Create purpose

`POST /api/{user_id}/projects/{project_id}/purposes`

```json
{"description": "Architecture & System Design"}
```

- Requires `user_id` to be a project Manager for `project_id` (`OrganizationService.require_manager`).
- `description` is required and must be a non-empty string after trimming (`422` if missing or blank).
- Inserts into `[Purpose] ([description], [project_id], [is_proposed])` and returns `201`:

```json
{
  "id": 5,
  "project_id": 1,
  "description": "Architecture & System Design",
  "is_proposed": false
}
```

### Create sprint

`POST /api/{user_id}/projects/{project_id}/sprints`

```json
{
  "name": "Sprint 4",
  "description": "API integration and QA",
  "start_date": "2026-11-28",
  "end_date": "2026-12-05"
}
```

- Requires `user_id` to be a project Manager for `project_id` (`OrganizationService.require_manager`).
- `name` is required (`1..100` chars, non-empty after trimming). `description` is optional (`null` or string).
- `start_date` and `end_date` are required (`YYYY-MM-DD`). Must satisfy `end_date >= start_date`; otherwise returns `400` (`422` for invalid date format).
- Inserts into `[Sprint] ([name], [description], [start_date], [end_date], [project_id], [is_proposed])` and returns `201`:

```json
{
  "id": 8,
  "project_id": 1,
  "name": "Sprint 4",
  "description": "API integration and QA",
  "start_date": "2026-11-28",
  "end_date": "2026-12-05",
  "is_proposed": false
}
```


## Delete a task

### `DELETE /api/{user_id}/projects/{project_id}/tasks/{task_id}`

This endpoint handles deletion of both personal and official tasks.

### Authorization

- **Personal task:** The authenticated owner may delete their personal task, subject to service-level restrictions.
- **Official task:** A project Manager may delete an eligible official task.
- `user_id` must match the authenticated user.
- Project membership alone does not grant permission to delete another member's personal task.

A mismatch returns HTTP `403 Forbidden`:

```json
{
  "detail": "user_id must match the authenticated user."
}
```

### Processing

The router calls:

```python
service.delete_task(user_id, project_id, task_id)
```

The service is responsible for:
1. Checking that the task exists and belongs to the specified project.
2. Checking personal-task ownership or official-task Manager permissions.
3. Validating deletion preconditions.
4. Removing dependent records in the correct foreign-key order.
5. Deleting the task within a database transaction.

### Response

Returns `204 No Content` with an empty response body.

Errors are returned as JSON:

```json
{
  "detail": "Error description"
}
```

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


## Errors

| Status | Meaning                                                  |
| ------ | -------------------------------------------------------- |
| 400    | Invalid assignment, deadline, or related project entity. |
| 401    | Authentication required.                                 |
| 403    | Authenticated user mismatch or insufficient permissions. |
| 404    | Project, task, or resource not found.                    |
| 409    | Conflicting task update or deletion.                     |
| 422    | Invalid path parameters, request body, or task JSON.     |
| 500    | Unexpected internal error.                               |
| 502    | Invalid assignment integration result.                   |
| 503    | Assignment integration unavailable or not connected.     |

Known service failures are raised as `TaskError(status_code, detail)` in `TaskService`
(note: `create_manual_task` in `task_router.py` catches `Exception` and returns `500`, and
`task_router.py` / `main.py` do not register a global `TaskError` exception handler on
the other manual-task routes).

DELETE endpoints return an empty body only on successful `204 No Content` responses. Errors return their corresponding JSON response.
