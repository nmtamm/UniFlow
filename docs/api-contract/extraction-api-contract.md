# Extract Task REST API

## Sources and scope

This contract follows:

- [Use Case Specifications](../requirements/Use_Case_Specifications.pdf), version 1.2,
  UC 2.6, basic steps 1–4 and the extraction-related alternatives.
- [Architecture Scenario 6](../system-architecture/architecture.md):
  `POST /api/extract { channel_id }` and ephemeral client-side candidate staging.
- [Design V4](../analysis%20and%20design/Design-V4.md): the candidate JSON schema,
  explicit nulls for unresolved fields, maximum 30 tasks, and unchanged extraction
  cursor until the manager submits review. This document calls extraction UC 2.5;
  the newer use-case specification numbers it UC 2.6.

This change implements the REST boundary only. Message retrieval, project
resolution, AI inference/retries/fallback, fact validation, manager approval,
batch dispatch, member acceptance/rejection, and frontend wiring belong to their
respective integrations. No database schema changes are needed for this boundary.

## Request

`POST /api/extract`

```json
{"channel_id": "123456789012345678"}
```

`channel_id` is a required, nonblank string of at most 100 characters. Surrounding
whitespace is trimmed. Keep platform IDs as strings, including negative Telegram
chat IDs. The integration resolves the selected channel to its linked project.
The API does not treat this value as a project database ID or a URL to fetch.

No other fields are accepted. In particular, clients cannot supply raw messages,
project purposes, a fetch checkpoint, or a manager ID/role as proof of access.
Missing/malformed JSON and invalid request fields return FastAPI HTTP `422`.

## Response: candidates for review

HTTP `200`, including when no tasks are found:

```json
{
  "tasks": [
    {
      "ref": "t1",
      "description": "Write tests for the extraction API.",
      "assignee_id": "u_04",
      "parent_ref": null,
      "purpose": "Testing",
      "due_date": "2026-11-15T23:59:00+07:00",
      "attachments": []
    }
  ],
  "no_task_reason": null
}
```

- At most 30 candidates. Every displayed candidate field is required; unknown
  fields are rejected. Description is nonblank and at most 600 characters.
- `ref` is a temporary reference, not a persisted task ID.
- `assignee_id`, `due_date`, and `parent_ref` may be null. Missing/ambiguous
  assignees and deadlines stay null for the manager to review.
- A non-null `due_date` is an ISO datetime with an explicit UTC offset. The
  returned string retains the integration's timezone representation.
- `purpose` is a nonblank project purpose string. Matching it against the current
  project's purposes is the extraction validator's responsibility.
- `attachments` contains URI strings, preserved character for character.
  Verifying those links against the source messages belongs to the extraction
  validator; the REST endpoint never fetches the links.
- `no_task_reason` must be null when candidates exist.

When no tasks are found:

```json
{
  "tasks": [],
  "no_task_reason": "No actionable tasks were found in these messages."
}
```

An empty result requires a nonblank reason. The REST layer validates the
integration's response shape. Malformed integration output returns HTTP `502`,
not a caller-facing `422`, and the raw invalid output is not returned.

## Staging and cursor behavior

Candidates are returned for client-side staging. This endpoint does not insert
`Task` or `Resource` records, dispatch notifications, or update `last_fetched_at`
or the AI Summary checkpoint. Refreshing calls the extraction integration again.

The separate pipeline integration must read the complete message window
`last_fetched_at < timestamp <= request_time`. The extraction cursor may advance
only when the separate manager-review submission workflow succeeds. Never use
`latest_summarization_time` as the task extraction cursor.

## Integration and authorization

`app/services/extraction_services.py` defines `ExtractionBackend` and
`ExtractionService`. Connect the separately implemented pipeline through the
FastAPI dependency `get_extraction_service` in `extraction_router.py`:

```python
def get_extraction_service():
    return ExtractionService(backend=authorized_extraction_backend)
```

The backend implements `extract(channel_id)`, returning an `ExtractionResponse`
or a dictionary with the same structure. It resolves the linked project, verifies
access using trusted authentication context, loads members/purposes/messages, and
invokes the existing extraction/fact-validation pipeline. Missing purposes must
block extraction. The integration owns unique refs, one-level parent relations,
member/purpose membership checks, source-link checks, and model retry/fallback.

The factory can use FastAPI dependencies to bind a verified principal to the
backend. The current login implementation does not issue a verified session
token; this task does not add an authentication system. Before wiring a live
pipeline, the integration must enforce the logged-in channel administrator /
manager precondition and must not trust a submitted user ID or role.

By default the backend is unconnected and the endpoint returns HTTP `503`,
without connecting to a bot, model provider, or database. No candidate data is
fabricated and no unprotected live pipeline is enabled.

## Errors

Known integration failures raise `ExtractionError(status_code, detail,
retry_after=None)`, where `detail` is a safe client-facing message.

| Status | Meaning |
| --- | --- |
| 400 | Project has no extraction purposes or an invalid configuration. |
| 401 | Authentication required. |
| 403 | Manager/channel administration permission required. |
| 404 | Channel or linked project not found. |
| 409 | A conflicting extraction is already running. |
| 413 | Integration's message window/input limit exceeded. |
| 422 | Invalid HTTP request. |
| 429 | Provider quota/rate limit exceeded; optional `Retry-After` in seconds. |
| 502 | Pipeline failure or malformed integration result. |
| 503 | Integration not connected or unavailable. |
| 504 | Pipeline timeout. |
| 500 | Unexpected error; internal details are hidden. |

Other than FastAPI's `422` validation arrays, errors use `{"detail": "..."}`.

## Tests

From `src/backend`, install `requirements-dev.txt` and run:

```bash
python -m unittest discover -s tests -v
```

The tests use integration doubles, exercise the endpoint with the actual Design V4
worked output, and require no live database, messaging platform, or AI provider.
