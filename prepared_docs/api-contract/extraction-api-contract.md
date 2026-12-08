# Extracted Task API Contract

This document describes the extraction routes currently registered in
`src/backend/app/routers/task_router.py`. The earlier proposed
`POST /api/extract` candidate-staging contract is not wired to the router.

All routes below are mounted under `/api`. The current routes do not declare a
verified-user dependency. `user_id` is present in the path but is not used to
authorize the operation.

## Request extraction

### `POST /api/{user_id}/projects/{project_id}/extracted-tasks`

No request body is read. The endpoint calls the legacy extraction workflow for
`project_id`, which loads messages for the project's configured Discord or
Telegram platform, calls Gemini, stores extracted candidates in the temporary
extraction tables, and updates the project's extraction timestamp.

Success (`200`) returns one of:

```json
{"success": true, "message": "Tasks extracted successfully."}
```

```json
{"success": false, "message": "No tasks extracted."}
```

If extraction throws for every configured API key, the endpoint still returns
`200`:

```json
{
  "success": false,
  "message": "Failed to extract tasks with all available GEMINI_API_KEYS."
}
```

The current response does not return the candidate array. Fetch candidates using
the GET endpoint below.

## List extracted tasks

### `GET /api/{user_id}/projects/{project_id}/extracted-tasks`

Returns an array of staged task objects:

```json
[
  {
    "id": 31,
    "title": "Review the prototype",
    "project_id": 7,
    "description": "Check the interactive draft.",
    "due_date": "2026-12-10T23:59:00",
    "user_id": 12,
    "sprint_id": null,
    "purpose_id": 5,
    "attachments": ["https://files.example.com/prototype.pdf"]
  }
]
```

`attachments` is a list of URLs from the temporary task-resource table. If the
database connection is unavailable or reading fails, the current router returns
an internal-server error; an empty array means no candidates were found.

## Edit an extracted task

### `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{task_id}`

Request body (`ExtractedTaskResponse`):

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
leaves neither changed. An empty list is a real value and removes every link.

## Promote a candidate

### `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{task_id}/promote`

No request body is read. The route loads the staged task by `{task_id}`, creates
a regular task from it, removes its staged resources, and deletes the staged
record.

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
