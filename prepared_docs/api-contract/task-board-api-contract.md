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

| Method  | Path                                                          | Success response                                                 |
| ------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `GET`   | `/api/{user_id}/projects/{project_id}/tasks`                  | `200`, `TaskResponse[]`; an empty project returns `[]`.          |
| `GET`   | `/api/{user_id}/projects/{project_id}/tasks/{task_id}`        | `200`, `TaskResponse`.                                           |
| `POST`  | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/accept` | `200`, accepted `TaskResponse`.                                  |
| `PATCH` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/status` | `200`, updated `TaskResponse`.                                   |
| `POST`  | `/api/{user_id}/projects/{project_id}/tasks/{task_id}`        | `200`, `{"success":true,"message":"Task edited successfully."}`. |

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

| Method   | Path                                                             | Success                  |
| -------- | ---------------------------------------------------------------- | ------------------------ |
| `POST`   | `/api/projects/{project_id}/tasks`                               | `201`, `TaskResponse`.   |
| `PATCH`  | `/api/tasks/{task_id}?user_id={user_id}`                         | `200`, `TaskResponse`.   |
| `GET`    | `/api/tasks/{task_id}/resources?user_id={user_id}`               | `200`, `TaskResource[]`. |
| `POST`   | `/api/tasks/{task_id}/resources?user_id={user_id}`               | `201`, `TaskResource`.   |
| `DELETE` | `/api/tasks/{task_id}/resources/{resource_id}?user_id={user_id}` | `204`, empty body.       |
| `DELETE` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}`           | `204`, empty body.       |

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

| Method | Path                                            | Response       |
| ------ | ----------------------------------------------- | -------------- |
| `GET`  | `/api/{user_id}/projects`                       | Project array. |
| `GET`  | `/api/{user_id}/projects/{project_id}/role`     | Role value.    |
| `GET`  | `/api/{user_id}/projects/{project_id}/members`  | Member array.  |
| `GET`  | `/api/{user_id}/projects/{project_id}/sprints`  | Sprint array.  |
| `GET`  | `/api/{user_id}/projects/{project_id}/purposes` | Purpose array. |

These legacy project-read routes do not declare a verified-user dependency.
Task organization routes do:

| Method | Path                                                               | Success                                                |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------------ |
| `POST` | `/api/projects/{project_id}/sprints`                               | `201`, created sprint.                                 |
| `POST` | `/api/projects/{project_id}/purposes`                              | `201`, created purpose.                                |
| `POST` | `/api/projects/{project_id}/sprint-assignments`                    | `204`, assigned to an existing sprint.                 |
| `POST` | `/api/projects/{project_id}/purpose-assignments`                   | `204`, assigned to an existing purpose.                |
| `GET`  | `/api/projects/{project_id}/sprint-proposals`                      | `200`, pending sprint draft and remaining task count.  |
| `PUT`  | `/api/projects/{project_id}/sprint-proposals`                      | `200`, saved sprint draft.                             |
| `POST` | `/api/projects/{project_id}/sprint-proposals`                      | `200`, sprint draft after adding AI suggestions.       |
| `POST` | `/api/projects/{project_id}/sprint-proposals/{proposal_id}/apply`  | `200`, with an Apply status.                           |
| `GET`  | `/api/projects/{project_id}/purpose-proposals`                     | `200`, pending purpose draft and remaining task count. |
| `PUT`  | `/api/projects/{project_id}/purpose-proposals`                     | `200`, saved purpose draft.                            |
| `POST` | `/api/projects/{project_id}/purpose-proposals`                     | `200`, purpose draft after adding AI suggestions.      |
| `POST` | `/api/projects/{project_id}/purpose-proposals/{proposal_id}/apply` | `200`, with an Apply status.                           |

All organization routes require an authenticated Manager of the project.

### Assign directly from Choose manually

The sprint route accepts `{ "sprint_id": 11, "task_ids": [10, 12] }`. The
purpose route replaces `sprint_id` with `purpose_id`. The destination must
belong to the project. The tasks must be official project tasks, with the
corresponding `sprint_id` or `purpose_id` still `NULL`. If a task was already
assigned, return `409` and roll back the batch. A missing destination or task
outside the project returns `404`.

After the SQL batch commits, remove these task IDs from the pending draft of the
same project and kind. Keep its `proposal_id`, keep the other assignments, and
increase `revision` once if any entries were removed. An empty draft can be
edited or extended later. A failed write leaves the draft unchanged. A sprint
assignment has no effect on the purpose draft.

### Read, save, and generate pending proposals

Each project can have one Sprint draft and one Purpose draft. GET, PUT, and POST
return `{ "proposal": null, "remaining_task_count": 3 }` when there is no draft,
or return the draft object in `proposal`. Each draft has a `proposal_id` and a
positive integer `revision`. A Sprint draft has `sprints` and `assignments`,
where each assignment has `task_id` and `sprint_key`. A Purpose draft uses
`purposes` and `purpose_key`. A destination with a null database ID is proposed
for creation. `remaining_task_count` is an integer and excludes tasks that are
already represented in the eligible part of the draft.

- **GET** reads the eligible tasks and returns a filtered view of the draft.
  It does not change the stored draft or call Gemini.
- **PUT** accepts `expected_proposal` and the complete destinations and
  assignments. Use `expected_proposal: null` to create the first draft or
  `{ "proposal_id": "...", "revision": 5 }` to edit the current one. Null
  assignment keys are omitted from the saved draft. A successful save returns
  the new revision and does not update official task assignments.
- **POST** accepts `expected_proposal` in the same format. It calls Gemini only
  when eligible task IDs are still missing from the draft, then merges the new
  suggestions. An outdated draft version returns `409`.

### Apply a pending proposal

Manual choices made inside **Suggest with AI** and Gemini suggestions share the
same Apply route. Send `{ "expected_revision": 5 }` with the `proposal_id` in
the URL. The route uses the stored draft for that project and validates its ID,
revision, task eligibility and referenced destinations. An empty draft returns
`422`. An ID or revision mismatch returns `409` without changing the draft.
If selected tasks or referenced destinations have become unavailable, Apply
returns `409`, keeps the valid assignments in the same draft and increments
its revision so the Manager can review the new version. It does not write task
assignments in that case.

The current backend validates Apply and returns `200` with
`{"status": "not_persisted"}`. It keeps the pending draft and its revision in
memory for review. The tasks remain unassigned in SQL. A backend restart
clears the draft. Gemini still generates suggestions when requested.
Once SQL persistence is enabled, commit the assignments and draft deletion in
one transaction, then return `200` with `{"status": "persisted"}`. Errors
continue to use their HTTP error status.

### Database handoff

The [Organize tasks database handoff](organize-tasks-database-handoff.md) defines
the storage operations and gives a full example from draft creation through direct
assignment, revision conflict and Apply. The Python boundary is
`PendingProposalRepository` in
[`pending_repository.py`](../../src/backend/app/services/organization/pending_repository.py).

| Operation                                                     | Input                                                                                                         | Output and effects                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read eligible tasks for GET, PUT, POST, and Apply             | `project_id` and kind                                                                                         | List of official task IDs and metadata for that project where the matching assignment field is `NULL`. A read does not write any records.                                                                                                                                                                |
| Read existing destinations for PUT, POST, and Apply           | `project_id` and kind                                                                                         | Sprint or Purpose records owned by the project. Apply checks each existing destination referenced by the draft.                                                                                                                                                                                          |
| Read or save a pending draft                                  | `project_id`, kind, and for writes the expected proposal ID/revision, destinations and assignments            | Read returns a draft or null. Save compares the expected version, replaces or merges the draft, increments the revision and returns the saved state. A version conflict leaves the current draft intact.                                                                                                 |
| `remove_tasks_from_pending_proposal` from a direct assignment | The open transaction, `project_id`, kind and committed task IDs                                               | Remove only the matching draft assignment rows. Increment its revision once when any rows are removed. The SQL hook belongs before the direct assignment commits so both updates succeed or roll back together. The hook is currently commented and draft cleanup runs in process after SQL commits.     |
| `apply_pending_proposal`                                      | `project_id`, kind, `proposal_id`, expected revision, referenced destination definitions and task assignments | Recheck the revision and task eligibility inside the transaction. Create only referenced new destinations, assign tasks using conditional updates and delete the pending draft on success. On conflict, roll back all destination and task writes and return `409`. The SQL call is currently commented. |

## Feedback and notifications

The current feedback routes are project-scoped, not the task-scoped routes
proposed by the frontend:

| Method | Path                                                                                      | Behavior                                                   |
| ------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET`  | `/api/{user_id}/projects/{project_id}/feedbacks`                                          | Return feedback rows filtered to the project.              |
| `POST` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks`                          | Create feedback from an `AssignmentFeedbackResponse` body. |
| `GET`  | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}` | Get a feedback row by ID.                                  |
| `POST` | `/api/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply`                      | Reply using `{manager_feedback, status}`.                  |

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

To mark one notification as read, send
`POST /api/{user_id}/projects/{project_id}/notifications/{notification_id}/mark-read`
with the recipient's bearer token and no request body. Use the notification's
`id` from the list response. The route returns `200 {"success":true}` even if
that notification was already read. It returns `401` for missing or invalid
authentication, `403` when the token belongs to a different user, and `404`
when the notification is unavailable to the recipient in that project.

## Extraction

Extraction is available through
`POST /api/{user_id}/projects/{project_id}/extracted-tasks`, followed by GET,
edit, promote, or discard routes. See the
[Extracted Task API Contract](extraction-api-contract.md). The path `user_id`
is not currently verified by those handlers.
