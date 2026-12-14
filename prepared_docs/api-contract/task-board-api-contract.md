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
  "resources": [
    {
      "id": 20,
      "task_id": 42,
      "link": "https://files.example.com/prototype.pdf"
    }
  ],
  "review": null
}
```

`resources` is a list of `{id, task_id, link}` objects (`TaskResource[]`). Use the
dedicated resource routes when adding or removing individual attachments.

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
    "resources": [],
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

| Method   | Path                                                                             | Success                            |
| -------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| `POST`   | `/api/{user_id}/projects/{project_id}/tasks`                                     | `200`, `TaskResponse`.             |
| `PATCH`  | `/api/{user_id}/projects/{project_id}/tasks/{task_id}`                           | `200`, `TaskResponse`.             |
| `GET`    | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/resources`                 | `200`, `TaskResource[]`.           |
| `POST`   | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/resources`                 | `201`, `TaskResource` or list.     |
| `DELETE` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}`   | `204`, empty body.                 |
| `DELETE` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}`                           | `204`, empty body.                 |

Creation uses `multipart/form-data` (`task` JSON string for `TaskCreate` plus
optional `files` parts). `personal` and `is_rework` default to `false`; personal
tasks and rework tasks start at `to-do`, while other assigned project tasks start
at `pending-accept`. Only the personal-task owner can create a personal task. A
Manager is required to create an official or rework task. See the
[full request and response contract](manual-task-api-contract.md).

The `user_id` path value on `PATCH`, `DELETE`, and resource routes must match the
verified Bearer caller (`403` on mismatch); `POST /{user_id}/projects/{project_id}/tasks`
uses the path `user_id` as `actor_user_id`. Personal tasks are private to their
owner. Core metadata is Manager-only for project tasks and locked in
`in-review`/`done`; the owner may edit personal-task metadata. Resource changes
are available to the assignee or project Manager while the task is editable.
Resource reads follow task visibility.

## Rework

Create a rework child through `POST /api/{user_id}/projects/{project_id}/tasks`
with `is_rework: true` and a `parent_task_id`. The parent must be a project task in
`in-review` with no open child. Only a project Manager may create it. The child
starts at `to-do`, and the parent changes to `rework-requested` in the same
transaction. The parent automatically reaches `done` after all children finish.
There is no `/api/tasks/{task_id}/rework` route.

## Project data and task organization

Project metadata and task organization routes currently include:

| Method | Path                                                                               | Response / Success                                     |
| ------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `GET`  | `/api/{user_id}/projects`                                                          | Project array.                                         |
| `GET`  | `/api/{user_id}/projects/{project_id}/role`                                        | Role value.                                            |
| `GET`  | `/api/{user_id}/projects/{project_id}/members`                                     | Member array.                                          |
| `GET`  | `/api/{user_id}/projects/{project_id}/sprints`                                     | Sprint array.                                          |
| `GET`  | `/api/{user_id}/projects/{project_id}/sprint-ids`                                  | Sprint ID array.                                       |
| `GET`  | `/api/{user_id}/projects/{project_id}/purposes`                                    | Purpose array.                                         |
| `GET`  | `/api/{user_id}/projects/{project_id}/purpose-ids`                                 | Purpose ID array.                                      |
| `POST` | `/api/{user_id}/projects/{project_id}/sprints`                                     | `201`, created sprint.                                 |
| `POST` | `/api/{user_id}/projects/{project_id}/purposes`                                    | `201`, created purpose.                                |
| `POST` | `/api/{user_id}/projects/{project_id}/sprint-assignments`                          | `204`, assigned to an existing sprint.                 |
| `POST` | `/api/{user_id}/projects/{project_id}/purpose-assignments`                         | `204`, assigned to an existing purpose.                |
| `GET`  | `/api/{user_id}/projects/{project_id}/sprint-proposals`                            | `200`, pending sprint draft and remaining task count.  |
| `PUT`  | `/api/{user_id}/projects/{project_id}/sprint-proposals`                            | `200`, saved sprint draft.                             |
| `POST` | `/api/{user_id}/projects/{project_id}/sprint-proposals`                            | `200`, sprint draft after adding AI suggestions.       |
| `POST` | `/api/{user_id}/projects/{project_id}/sprint-proposals/{proposal_id}/apply`        | `200`, `{"status": "persisted"}`.                      |
| `GET`  | `/api/{user_id}/projects/{project_id}/purpose-proposals`                           | `200`, pending purpose draft and remaining task count. |
| `PUT`  | `/api/{user_id}/projects/{project_id}/purpose-proposals`                           | `200`, saved purpose draft.                            |
| `POST` | `/api/{user_id}/projects/{project_id}/purpose-proposals`                           | `200`, purpose draft after adding AI suggestions.      |
| `POST` | `/api/{user_id}/projects/{project_id}/purpose-proposals/{proposal_id}/apply`       | `200`, `{"status": "persisted"}`.                      |

These routes do not declare a verified-user Bearer dependency; organization
endpoints check that the path `user_id` has the `manager` role via
`OrganizationService.require_manager`.

### Assign directly from Choose manually

The sprint route accepts `{ "sprint_id": 11, "task_ids": [10, 12] }`; the purpose
route accepts `{ "purpose_id": 21, "task_ids": [10, 12] }`. Each updates the
selected tasks via `TaskService.update_task_sprint_id` / `update_task_purpose_id`
and returns `204`.

### Read, save, generate, and apply proposals (SQL-backed)

Proposals are stored in SQL (`Temp_Proposal`, `Sprint.is_proposed`, and
`Purpose.is_proposed`) via `OrganizationRepository`:

- **GET** returns `{ "proposal": { "proposal_id": "...", "revision": 1, "sprints" | "purposes": [...], "assignments": [...] }, "remaining_task_count": <int> }`.
- **PUT** saves `Temp_Proposal` rows via `add_or_update_proposal` and returns the refreshed GET shape (`sprint_key` uses `"sprint-<id>"`, `purpose_key` uses `"<id>"`).
- **POST** generates AI proposals via `OrganizationService.create_sprint_proposal` / `create_purpose_proposal` across `GEMINI_API_KEYS` and returns the refreshed GET shape.
- **POST .../apply** assigns tasks via `TaskService`, clears `is_proposed` on used sprints/purposes, removes `Temp_Proposal` entries, and returns `200 {"status": "persisted"}`.

See the [Organize tasks database handoff](organize-tasks-database-handoff.md) for the SQL storage layout.

## Feedback and notifications

The current feedback routes are project-scoped, not the task-scoped routes
proposed by the frontend:

| Method | Path                                                                                      | Behavior                                                   |
| ------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET`  | `/api/{user_id}/feedbacks`                                                                | Return all feedback rows.                                  |
| `GET`  | `/api/{user_id}/projects/{project_id}/feedbacks`                                          | Return feedback rows filtered to the project.              |
| `POST` | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks`                          | Create feedback from an `AssignmentFeedbackResponse` body. |
| `GET`  | `/api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{assignment_feedback_id}` | Get a feedback row by ID.                                  |
| `POST` | `/api/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply`                      | Reply using `{manager_feedback, status}`.                  |

The backend does not currently register `GET/POST /api/tasks/{task_id}/feedback`
or `PATCH /api/tasks/{task_id}/feedback/{feedback_id}`. Those task-scoped
Send/Reply/Resend/Reject contracts are not implemented.

The existing project-scoped feedback handlers also do not declare a
verified-user dependency.

`GET /api/{user_id}/projects/{project_id}/stream` provides Server-Sent Events
(`notification`, `summary_status`, `extraction_status`, `reminder`).
`GET /api/{user_id}/notifications` returns
`{"success":true,"notifications":[...]}`. Mark all read with
`POST /api/{user_id}/projects/{project_id}/notifications/mark-all-read`; success
returns `{"success":true,"message":"All notifications marked as read."}`. These
notification routes do not declare a verified-user dependency.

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
