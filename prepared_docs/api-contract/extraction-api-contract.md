# Extracted Task API Contract

This document describes the extraction routes currently registered in
`src/backend/app/routers/task_router.py`. The earlier proposed
`POST /api/extract` candidate-staging contract is not wired to the router.

All routes below are mounted under `/api`. The current routes do not declare a
verified-user dependency. `user_id` is present in the path but is not used to
authorize the operation.

## Request extraction

### `POST /api/{user_id}/projects/{project_id}/extracted-tasks`

No request body is read. The route supports two execution modes depending on
`PROJECT_BYO_LLM_ENABLED`:

- When `PROJECT_BYO_LLM_ENABLED=true`, it verifies a signed Bearer token and
  checks that `user_id` matches the caller (`403` on mismatch, `401` if missing
  or invalid), then delegates to `ProjectRuns.run(..., "extract", ...)` (returning
  `ExtractionStatusResponse` and `Retry-After` when in cooldown).
- When `PROJECT_BYO_LLM_ENABLED=false` (legacy mode), it loads the project
  (`404` if missing), checks `llm_call_enabled` and `extraction_status`, and
  calls `ExtractionService().auto_extract_task(...)` with `GEMINI_API_KEYS`.

Returns `200` with `ExtractionStatusResponse`:

```json
{
  "project_id": 7,
  "status": "completed",
  "reason": null,
  "message": "Extraction completed successfully."
}
```

If all configured Gemini API keys fail in legacy mode, the endpoint returns
`200` with `"status": "failed"` and `"message": "Extraction failed after trying all API keys."`.

The current response does not return the candidate array. Fetch candidates using
the GET endpoint below.

One known limit of what this step stores, worth knowing when a candidate comes
back with fewer attachments than the chat message had:
`Temp_Extracted_Task_Resource.url` is `NVARCHAR(255)`, and a chat attachment URL
can be longer. The `INSERT` then fails, the error is only logged, and the
candidate is saved without that one attachment. Files uploaded through the edit
endpoint are not affected — their stored object key is capped at 255 characters
by the storage backend.

## List extracted tasks

### `GET /api/{user_id}/projects/{project_id}/extracted-tasks`

Returns an array of staged task objects:

```json
[
  {
    "id": 31,
    "title": "Review the prototype",
    "description": "Check the interactive draft.",
    "user_id": 12,
    "due_date": "2026-12-10T23:59:00",
    "purpose_id": 5,
    "sprint_id": null,
    "attachments": ["https://files.example.com/prototype.pdf"]
  }
]
```

`attachments` is a list of URLs from the temporary task-resource table. If the
database connection is unavailable or reading fails, the current router returns
an internal-server error; an empty array means no candidates were found.

An attachment that was uploaded as a file is **stored** as its Backblaze B2
object key (`tasks/<uuid-hex>_<name>`, with whitespace in the name replaced by
`_` and the whole key capped at 255 characters), not as a URL — the same value a
manual task's resource row holds. This endpoint signs each such key into a presigned
URL valid for seven days before returning it, so every entry of `attachments` is
openable as it stands. A link someone pasted is already a URL and is returned
unchanged. If signing fails the raw key is returned rather than failing the whole
list.

Because the edit endpoint below *replaces* the whole list with what the client
sends, a presigned URL that comes back in an edit is turned into its object key
again before anything is written. The key is read out of the URL's own path — a
URL counts as one of ours only if it carries an `X-Amz-Signature` or
`X-Amz-Algorithm` parameter *and* a `tasks/<uuid-hex>_…` path segment — so the
edit costs no extra read, and a link someone pasted is never mistaken for a key.
A client therefore does not have to track which attachment is a file and which is
a link: send back exactly what this endpoint returned.

That mapping is also what keeps the stored value short:
`Temp_Extracted_Task_Resource.url` is `NVARCHAR(255)`, which an object key fits
comfortably and a presigned URL does not. A value too long for the column makes
the edit fail with `500` rather than being stored truncated.

## Edit an extracted task

### `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{task_id}`

Takes either a JSON body or a multipart form, so a candidate accepts links and
files the same way manual task creation does.

JSON body (`ExtractedTaskResponse`), for a save that attaches no file:

```json
{
  "id": 31,
  "title": "Review the prototype",
  "description": "Check the interactive draft.",
  "user_id": 12,
  "due_date": "2026-12-10T23:59:00",
  "purpose_id": 5,
  "sprint_id": null,
  "attachments": ["https://example.com/spec.pdf"]
}
```

Multipart form (`multipart/form-data`), for a save that uploads files:

| part | type | notes |
| --- | --- | --- |
| `task` | string | required; the JSON object above, serialised |
| `files` | file | repeatable; each part is uploaded and attached |

`user_id` and `due_date` are both nullable, because the columns are:
extraction regularly finds a task with nobody named and no date said out loud,
and a save whose whole purpose is to attach a file to such a candidate, or to
fill one of those two fields in, must not be refused.

`title` is **not** truncated by this route, and `[Temp_Extracted_Task].[title]`
is `NVARCHAR(100)`: a longer title is a truncation error from the driver and the
route answers `500`. The web client keeps within it by capping its title input at
100 characters; another client has to do the same until the repository cuts the
value the way the task create path already does.

The server streams every named `files` part to Backblaze B2 **before** writing,
and appends each resulting object key to `attachments`. So `attachments` carries
the links the candidate keeps, and the files are added to it — a file does not
need an entry there. A part with no filename is skipped, which is what a browser
sends for a file input that was never used.

The upload happens first on purpose: a storage failure answers `502` with
`Failed to upload file '<name>' to storage.` and leaves the candidate exactly as
it was, rather than saving the fields and losing the attachment.

Success (`200`):

```json
{"success": true, "message": "Extracted task edited successfully."}
```

The repository updates the task identified by the body `id`. The route currently
does not check that this ID matches the `{task_id}` path parameter or that the
candidate belongs to `{project_id}`.

`attachments` defaults to `[]` when the field is absent, so a client that never
sends it keeps working — but note what that means: the field is a **replacement**
of the candidate's whole resource list, not a patch, so omitting it from a body
that previously carried links clears them. Send the full list the candidate
should end up with. The links are written to `Temp_Extracted_Task_Resource` on
the same cursor and in the same transaction as the task fields, so a failure
leaves neither changed. An empty list is a real value and removes every link —
except that files uploaded in the same request are still appended, so an empty
`attachments` with one `files` part means "drop every link, keep this file".

Duplicates collapse and blank entries are dropped, so saving the same list twice
cannot double a link.

Removing an attachment removes the candidate's reference to it; the object itself
is left in the bucket, as it is when a manual task's resource is removed.

## Promote a candidate

`POST /api/{user_id}/projects/{project_id}/extracted-tasks/{task_id}/promote`

No request body is read. The route loads the staged task by `{task_id}`, constructs
a `TaskCreate` payload (so `user_id` and timezone-aware `due_date` must be valid),
calls `TaskService().create(...)`, and deletes the staged candidate. The
candidate's attachments move across **as stored** — an object key stays an object
key — so an uploaded file keeps working as a resource of the new task, which signs
it on read the same way. (A presigned URL would have expired.)

Success (`200`):

```json
{"success": true, "message": "Extracted task promoted successfully."}
```

The response does not include the new task ID. The current route does not check
that the candidate belongs to `{project_id}` or verify a manager role.

## Discard a candidate

### `DELETE /api/{user_id}/projects/{project_id}/extracted-tasks/{task_id}`

No request body is read. The route deletes staged resource links and then the
candidate.

Success (`200`):

```json
{"success": true, "message": "Extracted task discarded successfully."}
```

The route currently does not check that the candidate belongs to `{project_id}`
or verify a manager role.

## Relationship to the newer extraction schema

`src/backend/app/schemas/extraction.py` defines a separate request/response
contract for `channel_id` and client-side candidate staging. No router currently
uses `ExtractionService` or those schemas. Do not use the former `POST
/api/extract` contract as the description of the live routes until that
integration is wired.

## Error behavior

Path parameters are parsed as integers. Most failures in the legacy edit,
discard, and list handlers are converted to `500`; promote preserves its explicit
`404` and `500` errors. The auto-extraction handler retries configured Gemini
keys and represents failure in its `200` response rather than returning a
provider-specific HTTP error.
