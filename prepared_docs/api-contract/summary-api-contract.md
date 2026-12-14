# AI Summary REST API

Implements the HTTP summarization and checkpoint history endpoints in
`src/backend/app/routers/summary_router.py`.

---

## 1. Endpoints Overview

All paths include the `/api` prefix.

| Method | Path                                                   | Status | Behavior                                                                      |
| :----- | :----------------------------------------------------- | :----: | :---------------------------------------------------------------------------- |
| GET    | `/{user_id}/projects/{project_id}/summary/checkpoints` |  200   | Retrieve historical summary checkpoints in chronological order.               |
| POST   | `/{user_id}/projects/{project_id}/summarize`           |  200   | Trigger summarization via BYO-LLM `ProjectRuns` or the legacy Gemini runner.  |
| GET    | `/summaries`                                           |  200   | Retrieve historical checkpoints for a Telegram project member by server ID.   |

All path IDs represent positive SQL Server `INT` values (`1–2147483647` validated
on `POST /{user_id}/projects/{project_id}/summarize`).

**Authentication and authorization:**
- When `PROJECT_BYO_LLM_ENABLED=true`, `POST /{user_id}/projects/{project_id}/summarize`
  requires a signed Bearer token matching `user_id` (`401` if missing/invalid, `403`
  on user mismatch).
- `GET /{user_id}/projects/{project_id}/summary/checkpoints` and legacy `POST .../summarize`
  do not verify `user_id` against a Bearer token.
- `GET /summaries` checks that `messaging_account_id` belongs to the project
  identified by `server_id` (`403` if not a member, `404` if project not found).

Previously documented routes (`GET .../summary`, `GET .../summary/status`,
`GET/PUT .../summary/settings`, and `?async_mode=true`) are not present in the
current router. Project summary cadence/automation settings live in
[project-settings-api-contract.md](./project-settings-api-contract.md).

---

## 2. Generate a Project Summary

### Endpoint

`POST /api/{user_id}/projects/{project_id}/summarize`

No request body is read.

- **BYO-LLM mode (`PROJECT_BYO_LLM_ENABLED=true`):**
  Delegates to `run_project_ai(runs, response, project_id, "summary", user_id, caller_id)`.
  Returns `SummaryStatusResponse` (and sets `Retry-After` header in seconds when
  `retry_at` is returned, e.g. on `cooldown`).
- **Legacy mode (`PROJECT_BYO_LLM_ENABLED=false`):**
  Checks `ProjectService().get_project(project_id)` (`404` if missing),
  `ProjectService().llm_call_enabled(project_id)`, and `project.summarization_status`
  (`processing` short-circuits), then calls `SummaryService().summarize(client, project_id)`
  across `GEMINI_API_KEYS` (retrying on `SummaryError(503, ...)`).

Example response (`200`, `SummaryStatusResponse`):

```json
{
  "project_id": 1,
  "status": "completed",
  "reason": null,
  "latest_checkpoint_id": null,
  "message": "Summarization completed successfully.",
  "updated_at": null
}
```

---

## 3. Historical Summary Checkpoints

### Project-scoped endpoint

`GET /api/{user_id}/projects/{project_id}/summary/checkpoints`

Calls `SummaryService().get_checkpoints(project_id)` and returns `200 OK` with a
list of `SummaryCheckpointResponse` objects (`is_latest` is `true` for entries matching
the last checkpoint timestamp).

### Telegram bot endpoint

`GET /api/summaries?messaging_account_id={messaging_account_id}&server_id={server_id}`

Resolves `project_id` from `server_id` (`404` if project not found), verifies
`messaging_account_id` is a project member (`403` otherwise), and returns
`SummaryService().get_checkpoints(project.id)`.

Example response (`200`):

```json
[
  {
    "id": 1,
    "project_id": 1,
    "checkpoint": "2026-11-20T10:00:00Z",
    "summary": "## Overview\nInitial project kick-off discussion...",
    "is_latest": false
  },
  {
    "id": 2,
    "project_id": 1,
    "checkpoint": "2026-11-29T16:30:00Z",
    "summary": "## Overview\nSprint scope agreed...",
    "is_latest": true
  }
]
```

---

## 4. Persistence

- Historical checkpoints and summary texts are stored in `[Summary]` via
  `SummaryRepository` (`get_project_summaries`, `save`).
- `[Project].[latest_summarization_time]` and `[Project].[summarization_status]`
  are updated via `ProjectRepository`.
- `[Project].[auto_summary_enabled]`, `[Project].[auto_summary_interval_minutes]`,
  `[Project].[llm_cooldown_minutes]`, and `[Project].[max_messages_per_llm_run]`
  are persisted in `[Project]` and managed through Project Settings.
