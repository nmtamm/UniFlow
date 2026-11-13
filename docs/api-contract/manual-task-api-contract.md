# Manual Task Assignment REST API

## Basis and scope

This API follows UC 2.7 in the
[Use Case Specifications](../requirements/Use_Case_Specifications.pdf),
[Architecture Scenario 7](../system-architecture/architecture.md), and
[`schema.sql`](../../src/backend/app/database/schema.sql).

This change supplies HTTP routes, validation, response schemas, error handling,
and service interfaces. Authentication, database writes/transactions, notification
delivery, file uploads, and frontend wiring remain separate integrations.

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
Frontend demo IDs such as `u_tam`, `TASK-101`, and project names need mapping in
the separate frontend integration.

## Create and assign

`POST /api/projects/1/tasks`

```json
{
  "description": "Write manual assignment API tests.",
  "due_date": "2026-11-16T23:59:00+07:00",
  "user_id": 2,
  "parent_task_id": null,
  "sprint_id": null,
  "purpose_id": null,
  "resources": ["https://files.example.com/spec.pdf"]
}
```

`description`, `due_date`, and `user_id` are required. Description must not be
blank. The deadline must be a datetime with an explicit UTC offset. The three
relationship IDs are optional and nullable. `resources` defaults to an empty
list and accepts HTTP(S) links without whitespace. Link strings are preserved.

The acting manager is supplied by trusted authentication context when the
backend is connected. `user_id` identifies the assignee; it never identifies or
authorizes the caller. Client fields such as `manager_id`, `role`, `status`,
`assigned_time`, `personal`, and a separate `title` are rejected. The schema uses
one `description` column and server-owned task state.

Example response (`201`):

```json
{
  "id": 10,
  "project_id": 1,
  "description": "Write manual assignment API tests.",
  "assigned_time": "2026-11-13T12:00:00Z",
  "due_date": "2026-11-16T23:59:00+07:00",
  "user_id": 2,
  "status": "to-do",
  "personal": false,
  "parent_task_id": null,
  "sprint_id": null,
  "purpose_id": null,
  "resources": [
    {"id": 20, "task_id": 10, "link": "https://files.example.com/spec.pdf"}
  ]
}
```

The separate persistence integration must assign `assigned_time`, ensure
`due_date >= assigned_time`, and save the task plus initial resource associations
atomically. Following Scenario 7, manual creation returns `status: "to-do"` and
`personal: false`; it does not use the extracted-task approval workflow.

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

## Integration boundary and documented gaps

`ManualTaskBackend` in `app/services/manual_task_services.py` defines `create`,
`update`, `add_resource`, and `remove_resource`. Connect an authorized backend
using `get_manual_task_service` in `manual_task_router.py`:

```python
def get_manual_task_service():
    return ManualTaskService(backend=authorized_assignment_backend)
```

Bind a verified actor through the factory's FastAPI dependencies. The current
login API does not issue a verified session token. No authentication system is
added here, and client-supplied IDs or roles cannot stand in for authentication.
Until connected, all four routes return `503` without database writes.

Before performing writes, the integration must check the assignee's membership,
parent/sprint/purpose ownership in the same project, valid deadlines, and absence
of parent cycles. Personal tasks must use their separate authorization/workflow.

Two existing differences need resolution in those separate integrations:

- Scenario 7 refers to `Project.manager_id`, but the actual schema stores roles
  in `Project_Member` joined to `Role`. Manager authorization must use that model
  rather than query a nonexistent column.
- Scenario 7 creates manual tasks in `to-do`, whereas the current assignment
  notification trigger in `trigger.sql` fires on insertion of `pending-accept`.
  The frontend mock also uses a pending confirmation flow. This REST contract
  follows Scenario 7; the persistence/notification integration must reconcile
  delivery behavior before enabling a live backend. This change does not modify
  triggers or introduce duplicate notification writes.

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
