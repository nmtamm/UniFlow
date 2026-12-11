
# AI Summary REST API

Implements the HTTP, synchronous/asynchronous summarization, and persistence
portion of the AI Summary feature. The service uses message-source and AI
generator adapters. This API does not create or update tasks on the Kanban board.

---

## 1. Endpoints Overview

All paths include the `/api` prefix.

| Method | Path                                                   |   Status   | Behavior                                                               |
| :----- | :----------------------------------------------------- | :--------: | :--------------------------------------------------------------------- |
| GET    | `/{user_id}/projects/{project_id}/summary`             |    200     | Read the project's latest persisted summary.                           |
| GET    | `/{user_id}/projects/{project_id}/summary/checkpoints` |    200     | Retrieve historical summary checkpoints in chronological order.        |
| GET    | `/{user_id}/projects/{project_id}/summary/status`      |    200     | Check the status of asynchronous summarization.                        |
| POST   | `/{user_id}/projects/{project_id}/summarize`           | 200 or 202 | Generate a summary synchronously or schedule background summarization. |

All path IDs represent positive SQL Server `INT` values
(1–2147483647).

`user_id` identifies the requesting user, while `project_id` identifies
the target project.

**Authentication and authorization:** The current summary router does not
declare a verified current-user dependency or explicitly compare `user_id`
against the authenticated identity. Project access authorization must
therefore not be assumed from the path parameters alone.

The following endpoints are currently disabled (commented out) and are
not part of the active API:

- `GET /{user_id}/projects/{project_id}/summary/settings`
- `PUT /{user_id}/projects/{project_id}/summary/settings`

---

## 2. Generate a Project Summary

### Endpoint

`POST /api/{user_id}/projects/{project_id}/summarize`

The endpoint supports two execution modes through the `async_mode`
query parameter.

### 2.1 Synchronous mode (default)

Request:

`POST /api/{user_id}/projects/1/summarize`

Query parameters:

| Parameter    | Type    | Default | Description                                              |
| :----------- | :------ | :------ | :------------------------------------------------------- |
| `async_mode` | boolean | `false` | Determines whether summarization runs in the background. |

When `async_mode=false` or omitted:

1. The router creates a Gemini client using the configured API key.
2. Calls `service.summarize(client, project_id)`.
3. The service processes the summarization workflow.
4. The endpoint returns a `SummaryResponse` with HTTP `200 OK`.

Example response:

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

The response fields must match the current `SummaryResponse` schema.

### 2.2 Asynchronous mode

Request:

`POST /api/{user_id}/projects/1/summarize?async_mode=true`

When `async_mode=true`:

1. The router creates a Gemini client.
2. Sets the response status to `202 Accepted`.
3. Schedules `service.run_background_summarize()` using FastAPI `BackgroundTasks`.
4. Immediately returns a `SummaryAsyncTriggerResponse`.

Example response (`202`):

```json
{
  "status": "processing",
  "message": "Summarization task scheduled in background.",
  "project_id": 1
}
```

The background task receives the Gemini client and project ID.

The HTTP request does not wait for summary generation to finish.

---

## 3. Asynchronous Status Polling

### Endpoint

`GET /api/{user_id}/projects/{project_id}/summary/status`

The frontend uses this endpoint to monitor background summarization.

Example request:

`GET /api/2/projects/1/summary/status`

Example response:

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

| Status       | Description                                      |
| :----------- | :----------------------------------------------- |
| `idle`       | No active background summarization job.          |
| `processing` | Summary generation is currently running.         |
| `completed`  | Background summarization completed successfully. |
| `failed`     | Background summarization encountered an error.   |

The frontend should:

1. Start summarization using `async_mode=true`.
2. Receive the `202 Accepted` response.
3. Poll the status endpoint while the job is processing.
4. When the status becomes `completed`, retrieve the latest summary or refresh historical checkpoints.
5. When the status becomes `failed`, display the returned error information.

Background job status is maintained by the summary service and is
process-local in-memory state.

---

## 4. Retrieve the Current Summary

### Endpoint

`GET /api/{user_id}/projects/{project_id}/summary`

Retrieves the latest persisted summary without fetching new messages
or calling an AI model.

Example request:

`GET /api/2/projects/1/summary`

The endpoint calls:

`service.get(project_id)`

It returns a `SummaryResponse`.

Example response:

```json
{
  "project_id": 1,
  "summary": "## Overview\nCurrent project summary...",
  "reason": "generated",
  "model": null
}
```

If no summary exists, the response is intended to return a null summary
and an appropriate reason indicating that no summary is available.

The exact fields and nullability follow `SummaryResponse`.

---

## 5. Historical Summary Checkpoints

### Endpoint

`GET /api/{user_id}/projects/{project_id}/summary/checkpoints`

Retrieves historical summary checkpoints for the specified project.

The endpoint calls:

`service.get_checkpoints(project_id)`

Returns HTTP `200 OK` with a list of `SummaryCheckpointResponse` objects.

Example response:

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

The frontend can use these checkpoints to navigate between previous
summary versions through its summary history carousel.

---

## 6. Persistence

Summary text and historical checkpoints are stored in `[Summary]`.

The latest checkpoint timestamp is also written to:

`[Project].[latest_summarization_time]`

The minimum summarization interval is persisted in:

`[Project].[auto_summary_interval_minutes]`

The following settings and state are currently process-local:

- `auto_summary_enabled`
- `min_messages`
- Background summarization job status.

They are not persisted in a `[SummarySettings]` table by the current
implementation.

---

## 7. Error Handling

The summary router uses `SummaryError` to represent known service and
repository failures.

The `execute()` helper converts these errors into HTTP responses and
includes a `Retry-After` header when `retry_after` is provided.

| Status | Meaning                                                                     |
| :----- | :-------------------------------------------------------------------------- |
| 400    | Invalid summarization request or unsupported source configuration.          |
| 401    | Authentication required, if enforced by the application.                    |
| 403    | Insufficient project access, if enforced by the application.                |
| 404    | Project or requested summary resource not found.                            |
| 409    | A summary is already being generated for the project.                       |
| 422    | Invalid path parameter or query parameter.                                  |
| 429    | Summary cooldown or rate limit restriction. `Retry-After` may be returned.  |
| 502    | Message source or AI generator failure, or invalid/empty generated summary. |
| 503    | Database, message source, or AI generator unavailable.                      |
| 500    | Unexpected internal server error.                                           |

Unexpected exceptions handled by `execute()` are logged internally and
return:

```json
{
  "detail": "Unable to process the project summary."
}
```