# AI Summary REST API

Implements the HTTP, synchronous/asynchronous summarization, and persistence
portion of the AI Summary feature. The service uses message-source and AI
generator adapters. This API does not create or update tasks on the Kanban board.

---

## 1. Endpoints Overview

| Method | Path | Status | Behavior |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/projects/{project_id}/summary` | 200 | Read the project's current latest summary without fetching messages or calling AI. |
| `GET` | `/api/projects/{project_id}/summary/checkpoints` | 200 | Retrieve all historical summary checkpoints in chronological order for carousel navigation. |
| `GET` | `/api/projects/{project_id}/summary/status` | 200 | Check background summarization job status (`idle`, `processing`, `completed`, `failed`). Used for frontend polling. |
| `POST` | `/api/projects/{project_id}/summarize` | 200 or 202 | Runs synchronously by default; `?async_mode=true` queues a background job and returns `202`. |
| `GET` | `/api/projects/{project_id}/summary/settings` | 200 | Get project AI summary configuration (Auto-summary switch, min interval, min new messages). |
| `PUT` | `/api/projects/{project_id}/summary/settings` | 200 | Update project AI summary configuration. |

`project_id` is the positive integer primary key in table `[Project]`. An invalid or missing project returns `404`.

---

## 2. Asynchronous Flow & Polling Contract

1. **Synchronous mode (default)**: Call `POST /api/projects/{project_id}/summarize` without `async_mode=true`. The response is a `SummaryResponse` (`200`), including when no new summary is generated:

   ```json
   {
     "project_id": 1,
     "summary": "## Overview\nCurrent project summary...",
     "is_new": true,
     "latest_summarization_time": "2026-11-29T16:30:00Z",
     "new_messages_count": 12,
     "model": "gemini-3.5-flash-lite",
     "tokens_used": 900,
     "reason": "generated"
   }
   ```
2. **Asynchronous mode**: Call `POST /api/projects/{project_id}/summarize?async_mode=true`. Backend schedules a background task and immediately responds with `202 Accepted`:
   ```json
   {
     "status": "processing",
     "message": "Summarization task scheduled in background.",
     "project_id": 1
   }
   ```
3. **Status Polling (async mode only)**: Frontend polls `GET /api/projects/{project_id}/summary/status` while status is `processing`.
   ```json
   {
     "project_id": 1,
     "status": "completed",
     "reason": "generated",
     "latest_checkpoint_id": 15,
     "message": "Summary updated with 12 new messages.",
     "updated_at": "2026-11-29T16:30:00Z"
   }
   ```
   Possible status values:
   - `idle`: No active background job.
   - `processing`: AI is currently fetching delta messages and generating summary.
   - `completed`: Background job finished successfully and updated database.
   - `failed`: Job encountered an error (e.g., rate limit, network timeout); the
     status response includes the background error message.
4. **Fetching Content**: When status reaches `completed`, frontend may refresh `GET /api/projects/{project_id}/summary/checkpoints`. Synchronous mode already returns the summary result in the POST response.

The request body is optional. When supplied, it accepts `{"depth":"concise"}`,
where `depth` is `concise`, `detailed`, or `tasks_only`. The `async_mode` query
parameter defaults to `false`.

---

## 3. Historical Checkpoints (`GET /summary/checkpoints`)

Returns a list of all historical summaries recorded for the project:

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
    "summary": "## Overview\nSprint scope agreed...\n\n## Key Decisions\n...",
    "is_latest": true
  }
]
```

---

## 4. Summary Settings (`GET/PUT /summary/settings`)

### Request / Response Schema:
```json
{
  "project_id": 1,
  "auto_summary_enabled": false,
  "min_time_minutes": 30,
  "min_messages": 10
}
```

- `auto_summary_enabled` (`bool`): Process-local setting, default `false`. The current service does not use it to start automatic workers.
- `min_time_minutes` (`int`): Persisted to the Project row and normalized to at least `0`.
- `min_messages` (`int`): Process-local setting, normalized to at least `1`. The summarization workflow currently uses the `SUMMARY_MIN_NEW_MESSAGES` environment variable instead of this setting.

---

## 5. Current persistence

Summary text/checkpoints are stored in `[Summary]`; the latest checkpoint is
also written to `[Project].[latest_summarization_time]`. `min_time_minutes` is
persisted to `[Project].[auto_summary_interval_minutes]`. `auto_summary_enabled`,
`min_messages`, and background job status are process-local in-memory values;
they are not persisted in a `[SummarySettings]` table by the current code.

The SQL implementation is in
[`src/backend/app/services/summaries/repository.py`](../../src/backend/app/services/summaries/repository.py);
the service implementation is in
[`src/backend/app/services/summaries/service.py`](../../src/backend/app/services/summaries/service.py).

The summary routes currently do not declare a verified current-user dependency.
Do not treat `project_id` as proof that the caller may access that project.

---

## 6. Error Codes

| Status | Meaning |
| :--- | :--- |
| 400 | Unsupported platform or malformed platform/channel ID. |
| 404 | Project does not exist. |
| 409 | A summary is already running for this project. |
| 422 | Invalid path parameter or request body. |
| 429 | Summary cooldown is active (`Retry-After` may be returned). |
| 502 | Message source or AI generator failed, or returned an empty summary. |
| 503 | Database, message source, or AI generator is unavailable. |
| 500 | Unexpected internal server error. |
