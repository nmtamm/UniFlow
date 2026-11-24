# AI Summary REST API

Implements the HTTP and persistence portion of SAD scenario 5. Message ingestion,
AI inference, and frontend integration are separate tasks. This API does not
create or update tasks on the Kanban board.

## Endpoints

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/projects/{project_id}/summary` | Read the project's saved summary; no message fetch or AI call. |
| POST | `/api/projects/{project_id}/summarize` | Merge new messages into the saved summary through the integration interfaces. |

`project_id` is the positive integer primary key in `[Project]`, not the project
name used by the frontend demo. A missing project returns `404`.

POST accepts no body, `{}`, or an optional depth:

```json
{"depth": "concise"}
```

Allowed depths: `concise` (default), `detailed`, `tasks_only`. Invalid depths,
unknown fields, malformed JSON, and invalid project IDs return `422`.
The message window is always incremental; clients cannot replace the stored
summary, checkpoint, or message corpus through this endpoint.

## Response

Both endpoints return the same JSON structure:

```json
{
  "project_id": 1,
  "summary": "## Overview\nSprint scope agreed.\n\n## Key Decisions\n...",
  "is_new": true,
  "latest_summarization_time": "2026-11-13T12:30:00Z",
  "new_messages_count": 14,
  "model": "configured-model-name",
  "tokens_used": 1240,
  "reason": "generated"
}
```

`summary` and `latest_summarization_time` are null before the first summary.
The timestamp is UTC. Existing SQL Server `DATETIME` checkpoints are interpreted
as UTC. `model` and `tokens_used` describe the current generation only; a cached
or non-generated response uses null and zero respectively.

`new_messages_count` represents the number of eligible new messages scanned by
the backend during this request (always 0 for `GET /summary`). It is not a live
unread-message badge from chat platforms.

### Response Status (`reason`) by Endpoint

| Endpoint | `reason` | AI Called? | DB Updated? | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET /summary` | `cached` | No | No | Returns the saved summary directly from the database. |
| `POST /summarize` | `up_to_date` | No | No | No new messages found since the last checkpoint. |
| `POST /summarize` | `insufficient_messages` | No | No | Found fewer messages than the configured minimum threshold; messages remain eligible next time. |
| `POST /summarize` | `generated` | **Yes** | **Yes** | Successfully generated a new summary via AI and updated the saved checkpoint (`is_new: true`). |

Only `generated` returns `is_new: true`. Other outcomes preserve both project
fields and return the saved summary with HTTP `200`.

## Errors

Errors use FastAPI's `{"detail": "..."}` structure, except `422` validation
errors, whose `detail` is an array.

| Status | Meaning |
| --- | --- |
| 404 | Project does not exist. |
| 409 | Another summary request holds the project's summary lock. |
| 413 | Message window exceeds the configured limit; checkpoint unchanged. |
| 422 | Invalid request. |
| 429 | Cooldown active (`Retry-After` in seconds), or provider quota error. |
| 502 | Message source / generator failed, or returned an empty summary. |
| 503 | Database unavailable or an integration has not been connected. |
| 504 | Integration timed out. |
| 500 | Unexpected internal failure; internal details are not returned. |

Provider failures never update the saved checkpoint. SQL Server session
application locks serialize POST requests for each project across API workers;
locks are explicitly released even on failure. The API captures a whole-second
cutoff **before** message retrieval and inference, so messages arriving during
generation remain eligible for the next request. Both project fields are updated
in one SQL statement, invoking the existing summary notification trigger.

## Integration boundary

`app/services/summary_provider.py` defines `SummaryMessageSource`,
`SummaryGenerator`, and `GeneratedSummary`. No message crawler, model provider,
API key handling, or fallback implementation is included in this task.

The integration owner should supply implementations through the existing
FastAPI dependency `get_summary_service` in `summary_router.py`:

```python
def get_summary_service():
    return SummaryService(source=message_source, llm=summary_generator)
```

The message source must return the complete, chronologically ordered,
deduplicated window `project.checkpoint < timestamp <= until`, or raise
`SummaryError`. For a null checkpoint it returns messages up to `until`.
It must not silently truncate the window; raise `SummaryError(413, ...)` instead.
The generator receives the previous summary, delta messages, and requested depth,
and returns a nonempty `GeneratedSummary`. Integration errors should raise
`SummaryError` with the corresponding HTTP status.

Until connected, GET works against the existing database; POST returns `503`
after project lookup. It never returns fabricated AI content.

The current login API issues no verified session token. These routes follow the
existing backend's access model; authenticated project membership and manager
authorization require the separate authentication integration. They do not treat
a client-supplied user ID or role as proof of authorization.

## Configuration and tests

Server-side thresholds (environment variables):

| Variable | Default |
| --- | --- |
| `SUMMARY_MIN_NEW_MESSAGES` | `10` |
| `SUMMARY_COOLDOWN_MINUTES` | `30` |
| `SUMMARY_MAX_MESSAGES` | `1000` |

Per-project settings and UI wiring are outside this REST task. No database
migration is required: persistence uses the existing `latest_summary` and
`latest_summarization_time` columns on `[Project]`.

From `src/backend`, install `requirements-dev.txt` and run:

```bash
python -m unittest discover -s tests -v
```

Tests exercise the REST routes and persistence boundary with integration doubles;
they do not connect to a live SQL Server, chat platform, or model provider.
