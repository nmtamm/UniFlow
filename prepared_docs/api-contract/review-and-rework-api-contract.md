# Review and Rework API Contract

This document describes the review and rework behavior currently implemented by
the task and manual-task routes. All routes are mounted under `/api`.

## Task response and review field

Task responses include `review` (nullable), `parent_task_id`, and the task's
other fields. The database schema already defines `[Task].[review]`; this is not
a proposed schema change. `review` is stored when a task reaches `done` through
the status workflow.

Example:

```json
{
  "id": 904,
  "project_id": 1,
  "title": "Implement review and rework",
  "description": "Submitted for manager review.",
  "user_id": 2,
  "status": "done",
  "due_date": "2026-11-25T23:59:00+07:00",
  "personal": false,
  "assigned_time": "2026-11-20T09:00:00+07:00",
  "purpose_id": 1,
  "sprint_id": 1,
  "parent_task_id": null,
  "resources": [],
  "review": "The work meets the acceptance criteria."
}
```

## Routes

| Method and path                                                     | Behavior                                                                  | Success                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------- |
| `GET /api/{user_id}/projects/{project_id}/tasks`                    | List project tasks; personal tasks are filtered to their owner.           | `200`, `TaskResponse[]` |
| `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}`          | Get a project task, including `review` and `parent_task_id`.              | `200`, `TaskResponse`   |
| `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept`  | Accept an assigned `pending-accept` task.                                 | `200`, `TaskResponse`   |
| `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status` | Progress a task with optimistic status checking and optional review text. | `200`, `TaskResponse`   |
| `POST /api/{user_id}/projects/{project_id}/tasks`                    | Create an official, personal, or rework task (`multipart/form-data`).     | `200`, `TaskResponse`   |

The status request body is:

```json
{
  "expected_status": "in-review",
  "status": "done",
  "review": "The work meets the acceptance criteria."
}
```

`review` is optional in the request schema. It is required by the service when a
manager completes an official project task from `in-review`; it is optional for
the owner completing a personal task. The status route verifies that the
`user_id` in the path matches the Bearer-token identity.

## Status workflow

The execution transitions are sequential:

```text
pending-accept -> to-do -> on-going -> in-review -> done
                                         |
                                         +-> rework-requested (parent task)
```

- `POST .../accept` changes `pending-accept` to `to-do`; an already `to-do` task
  is an idempotent success. Other statuses return `409`.
- The assigned member moves a project task to `on-going` and then `in-review`.
- A project Manager completes an official task from `in-review` to `done` and
  must submit nonblank `review` text. A non-manager receives `403`.
- The owner of a personal task may progress it, including `in-review` to `done`;
  personal-task `review` text is optional. A different user, including another
  project manager, receives `403`.
- The status update checks `expected_status` and persists the status, completion
  time, and review in the same update. A stale status, invalid transition, or
  open child task blocks completion with `409`.
- When the last open child becomes `done`, the SQL trigger
  `trg_Task_ChainCascadeDone` advances its parent (and eligible ancestors) to
  `done`. A cascade-completed parent does not need its own review text.

The allowed database statuses also include `rework-requested`. It is an
intermediate parent-task state, not a separate Task Board column.

## Create a rework task

There is no `POST /api/tasks/{task_id}/rework` route in the current backend.
Create rework through the unified manual-task endpoint:

`POST /api/{user_id}/projects/{project_id}/tasks`

Send `multipart/form-data` with a `task` JSON string field (`TaskCreate`) and
optional `files` parts. Set `is_rework: true` and provide `parent_task_id`.
Example `task` JSON:

```json
{
  "title": "Rework: review prototype",
  "description": "Address the review comments.",
  "due_date": "2026-11-26T23:59:00+07:00",
  "user_id": 3,
  "personal": false,
  "is_rework": true,
  "parent_task_id": 906,
  "sprint_id": 1,
  "purpose_id": 3,
  "resources": []
}
```

The `is_rework` field defaults to `false`. A rework request must include a
non-empty description and a parent task; it cannot be personal. Only a Manager
of the project may create it. The parent must be a non-personal task in the same
project, in `in-review`, with no open child. Violations in `TaskService` raise
`TaskError` (`403`, `400`, or `409`; note `create_manual_task` currently catches
unexpected exceptions and returns `500`).

Successful creation returns `200` with a `TaskResponse`. The child starts
at `to-do`; in the same database transaction, the parent moves from `in-review`
to `rework-requested`. Resource links and optional uploaded files are accepted
by the same endpoint; see the [Manual Task API Contract](manual-task-api-contract.md).

## Authentication notes

The status and task read routes verify the path `user_id` against the current
Bearer identity. Manual task creation (`POST /api/{user_id}/projects/{project_id}/tasks`)
and `POST .../accept` currently do not declare a verified-user dependency: they use
the path `user_id` for role/assignee checks. Clients must not treat that path value
as proof of identity.

## Error responses

Errors use FastAPI's `{"detail": "..."}` shape.

| Status | Meaning                                                                       |
| ------ | ----------------------------------------------------------------------------- |
| `400`  | Missing required review text or invalid task data.                            |
| `401`  | Missing or invalid authentication for routes that require a token.            |
| `403`  | Caller is not the assignee, personal-task owner, or required project Manager. |
| `404`  | Task does not exist or is outside the requested project.                      |
| `409`  | Stale expected status, invalid transition, open child, or conflicting rework. |
| `422`  | Invalid request body or path parameter.                                       |
| `500`  | Unexpected persistence or route failure.                                      |
