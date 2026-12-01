# Task Board API Contract (Current Backend)

This contract describes the routes currently registered by the backend. All
paths include the `/api` prefix. Task creation, metadata editing, resource
management, and deletion are described in the
[Manual Task Assignment contract](manual-task-api-contract.md); extraction
routes are described in the [Extracted Task contract](extraction-api-contract.md).

## Task states and response

The database accepts `pending-accept`, `to-do`, `on-going`, `in-review`,
`rework-requested`, and `done`. `rework-requested` is a parent-task state, not a
separate board column.

Task Board reads return `TaskResponse` objects. Relevant fields include:

```json
{
  "id": 42,
  "task_id": 42,
  "project_id": 7,
  "title": "Review prototype",
  "description": "Verify the mobile layout.",
  "user_id": 12,
  "status": "in-review",
  "due_date": "2026-11-25T23:59:00+07:00",
  "personal": false,
  "assigned_time": "2026-11-20T09:00:00+07:00",
  "purpose_id": 5,
  "sprint_id": 3,
  "parent_task_id": null,
  "attachments": ["https://files.example.com/prototype.pdf"],
  "review": null
}
```

`task_id` is a compatibility alias for `id`. `attachments` is a list of URL
strings; use the manual-task resource routes when resource IDs are needed for
deletion. The manual-task create/update response uses a different `resources`
field containing `{id, task_id, link}` objects.

## Task routes

| Method | Path | Success response |
| --- | --- | --- |
| `GET` | `/api/{user_id}/projects/{project_id}/tasks` | `200`, `TaskResponse[]`; an empty project returns `[]`. |
| `GET` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}` | `200`, `TaskResponse`. |
| `POST` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/accept` | `200`, accepted `TaskResponse`. |
| `PATCH` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/status` | `200`, updated `TaskResponse`. |
| `POST` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}` | `200`, `{"success":true,"message":"Task edited successfully."}`. |

### List and detail

The list route returns all project tasks except personal tasks owned by another
user. The detail route returns `404` for a personal task owned by someone else.
Both routes verify that the path `user_id` matches the current Bearer-token
identity.

### Accept

`POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept` has no body.
The task assignee may accept a `pending-accept` task, moving it to `to-do`.
Accepting a task already in `to-do` is idempotent; another status returns `409`.
The route currently has no verified-user dependency: it uses the `user_id`
provided in the path when checking the assignee. The ID in the path is not proof
of caller identity.

An unlisted legacy fallback, `POST /api/tasks/{task_id}/accept?user_id=...`, is
also registered with `include_in_schema=False`.

### Status update

`PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`

```json
{
  "expected_status": "on-going",
  "status": "in-review",
  "review": null
}
```

`expected_status`, `status`, and optional nullable `review` are the request
fields. The service enforces sequential progress:

```text
to-do -> on-going -> in-review -> done
```

- The project-task assignee can move a task to `on-going` and `in-review`.
- A project Manager can complete an official task from `in-review` to `done`;
  nonblank `review` text is required.
- The owner can progress a personal task, including completing it with optional
  `review` text.
- A different user cannot complete another user's personal task.
- Completion is rejected with `409` while any child task is not `done`.
- The update is conditional on both task ID and `expected_status`. A stale
  request or rejected workflow transition returns `409`.

On successful completion, the database trigger advances eligible parent tasks
to `done` when all their children are complete. A parent completed by this
cascade may have a null `review`.

### Legacy task edit

`POST /api/{user_id}/projects/{project_id}/tasks/{task_id}` accepts an
`EditTaskRequest`:

```json
{
  "task": {
    "id": 42,
    "project_id": 7,
    "title": "Review prototype",
    "description": "Verify the mobile layout.",
    "user_id": 12,
    "status": "on-going",
    "due_date": "2026-11-25T23:59:00+07:00",
    "personal": false,
    "assigned_time": "2026-11-20T09:00:00+07:00",
    "purpose_id": 5,
    "sprint_id": 3,
    "parent_task_id": null,
    "attachments": [],
    "review": null
  },
  "feedback": null
}
```

`feedback` is optional. The path identity must match the verified caller; task
and project IDs in the request must match the path. If status changes, the
handler applies the same status service. A review cannot be changed through
this route without a status transition. Prefer the dedicated status PATCH for
status changes.

## Create, edit, resources, and delete

The current routes are:

| Method | Path | Success |
| --- | --- | --- |
| `POST` | `/api/projects/{project_id}/tasks` | `201`, `ManualTaskResponse`. |
| `PATCH` | `/api/tasks/{task_id}?user_id={user_id}` | `200`, `ManualTaskResponse`. |
| `GET` | `/api/tasks/{task_id}/resources?user_id={user_id}` | `200`, `TaskResource[]`. |
| `POST` | `/api/tasks/{task_id}/resources?user_id={user_id}` | `201`, `TaskResource`. |
| `DELETE` | `/api/tasks/{task_id}/resources/{resource_id}?user_id={user_id}` | `204`, empty body. |
| `DELETE` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}` | `204`, empty body. |

Creation supports JSON and multipart form data. `personal` and `is_rework`
default to `false`; personal tasks and rework tasks start at `to-do`, while
other assigned project tasks start at `pending-accept`. Only the personal-task
owner can create a personal task. A Manager is required to create an official
or rework task. See the [full request and response contract](manual-task-api-contract.md).

The `user_id` path/query values on these routes must match the verified caller.
Personal tasks are private to their owner. Core metadata is Manager-only for
project tasks and locked in `in-review`/`done`; the owner may edit personal-task
metadata. Resource changes are available to the assignee or project Manager
while the task is editable. Resource reads follow task visibility. File upload
is supported during creation; there are no separate attachment routes.

## Rework

Create a rework child through `POST /api/projects/{project_id}/tasks` with
`is_rework: true` and a `parent_task_id`. The parent must be a project task in
`in-review` with no open child. Only a project Manager may create it. The child
starts at `to-do`, and the parent changes to `rework-requested` in the same
transaction. The parent automatically reaches `done` after all children finish.
There is no `/api/tasks/{task_id}/rework` route.

## Project data and task organization

Project metadata routes currently include:

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/{user_id}/projects` | Project array. |
| `GET` | `/api/{user_id}/projects/{project_id}/role` | Role value. |
| `GET` | `/api/{user_id}/projects/{project_id}/members` | Member array. |
| `GET` | `/api/{user_id}/projects/{project_id}/sprints` | Sprint array. |
| `GET` | `/api/{user_id}/projects/{project_id}/purposes` | Purpose array. |

These legacy project-read routes do not declare a verified-user dependency.
Task organization routes do:

| Method | Path | Success |
| --- | --- | --- |
| `POST` | `/api/projects/{project_id}/sprints` | `201`, created sprint. |
| `POST` | `/api/projects/{project_id}/purposes` | `201`, created purpose. |
| `POST` | `/api/projects/{project_id}/sprint-assignments` | `204`. |
| `POST` | `/api/projects/{project_id}/purpose-assignments` | `204`. |
| `POST` | `/api/projects/{project_id}/sprint-proposals` | `200`, AI proposal. |
| `POST` | `/api/projects/{project_id}/sprint-proposals/{proposal_id}/apply` | `204`. |
| `POST` | `/api/projects/{project_id}/purpose-proposals` | `200`, AI proposal. |
| `POST` | `/api/projects/{project_id}/purpose-proposals/{proposal_id}/apply` | `204`. |

All organization routes require a verified caller who is a Manager of the
project. Proposal IDs are cached in process memory with their project IDs. The
apply handlers reject a project mismatch if a cached entry exists, but do not
require a cached entry to exist before accepting the submitted draft.

## Feedback and notifications

The current feedback routes are project-scoped, not the task-scoped routes
proposed by the frontend:

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/api/{user_id}/projects/{project_id}/feedbacks` | Return feedback rows filtered to the project. |
| `POST` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks` | Create feedback from an `AssignmentFeedbackResponse` body. |
| `GET` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}` | Get a feedback row by ID. |
| `POST` | `/api/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply` | Reply using `{manager_feedback, status}`. |

The backend does not currently register `GET/POST /api/tasks/{task_id}/feedback`
or `PATCH /api/tasks/{task_id}/feedback/{feedback_id}`. Those task-scoped
Send/Reply/Resend/Reject contracts are not implemented.

The existing project-scoped feedback handlers also do not declare a
verified-user dependency.

`GET /api/{user_id}/notifications` returns
`{"success":true,"notifications":[...]}`. Mark all read with
`POST /api/{user_id}/projects/{project_id}/notifications/mark-all-read`; success
returns `{"success":true,"message":"All notifications marked as read."}`. These
legacy notification routes do not declare a verified-user dependency.

## Extraction

Extraction is available through
`POST /api/{user_id}/projects/{project_id}/extracted-tasks`, followed by GET,
edit, promote, or discard routes. See the
[Extracted Task API Contract](extraction-api-contract.md). The path `user_id`
is not currently verified by those handlers.
