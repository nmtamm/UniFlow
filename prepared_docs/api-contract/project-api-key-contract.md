# Project AI Keys API

The **Your own AI keys** card lets a manager add Gemini keys for a single project.
The frontend uses an in-memory key list while `VITE_PROJECT_API_KEY_API=false`.
With both flags off, validation also uses the preview. With the keys flag on,
all four requests use REST, including validation. `VITE_AI_KEY_VALIDATE_API=true`
can enable the validation endpoint on its own during integration.

## Endpoints

| Method | Path | Success |
| --- | --- | --- |
| GET | `/api/{user_id}/projects/{project_id}/ai-keys` | `200` with the project's keys |
| POST | `/api/{user_id}/projects/{project_id}/ai-keys` | `201` with the updated collection |
| DELETE | `/api/{user_id}/projects/{project_id}/ai-keys/{key_id}` | `204` with an empty body |
| POST | `/api/ai-keys/validate?user_id={user_id}` | `200` with Google's verdict |

URLs below use the backend origin and the `/api` prefix. All endpoints require
`Authorization: Bearer <token>` and a matching `user_id` (path parameter on the
project-scoped routes, query parameter on `/api/ai-keys/validate`); a mismatch
returns `403`. The project-scoped endpoints also require the caller to manage that
project. Path IDs are positive integers. A missing or invalid token returns `401`,
a non-manager returns `403`, and an unknown project or key returns `404`. Errors
include a human-readable `detail` and may include a machine-readable `code`.

JSON requests use `Content-Type: application/json`. JSON responses use
`Content-Type: application/json`. Successful DELETE has an empty body.
The server responds with `Cache-Control: no-store` on collection and validation responses.

## Key collection

`GET /api/{user_id}/projects/{project_id}/ai-keys` and successful
`POST /api/{user_id}/projects/{project_id}/ai-keys` return the same shape. A project with no
keys returns `200` and `{"limits_unlocked":false,"keys":[]}` on GET.

```json
{
  "limits_unlocked": true,
  "keys": [
    { "id": 4, "key_hint": "AIza…7fQ2" },
    { "id": 5, "key_hint": "AQ.A…6K9f" }
  ]
}
```

- `limits_unlocked` is the project's current AI interval policy. It is `true` when the
  project can use shorter AI intervals and `false` when shared limits apply. An empty
  collection always has shared limits.
- `keys` is ordered oldest first, which is the order in which the backend tries project
  keys. Each row carries the ID used for deletion and a hint made from the first four and
  last four characters. The API never exposes the full key.
- A Gemini key can be used with multiple models. Model availability and quota belong to
  the backend's request flow. The collection carries no per-key availability or request counts.

## Add or validate a key

Both POST endpoints take the same body.

```json
{ "api_key": "AIzaSyB0dExampleExampleExampleExample7fQ2" }
```

The client trims copied input and removes wrapping quotes and a leading `NAME=`.
The server receives the key itself. Both sides require 20–500 characters after
trimming and allow letters, digits, dots, hyphens and underscores. Google determines
whether the key is valid. The client accepts sendable keys with unfamiliar prefixes.

`POST /api/ai-keys/validate?user_id={user_id}` requires authentication (matching `user_id`) and stores nothing. It returns
`200` when Google provides a usable verdict. Read `valid` for the verdict and `detail` for the message
to display. A key can be valid while quota for a request is unavailable.

```json
{ "valid": true, "detail": "Google accepted this key." }
```

The add endpoint verifies the key before storing it and returns the updated collection.
A project may store up to 10 keys. A duplicate key is scoped to the project.

| Status | Condition |
| --- | --- |
| `409` | Add only. Duplicate key (`api_key_duplicate`) or too many keys (`api_key_limit`). |
| `422` | The pasted key cannot be sent (`api_key_malformed`). |
| `502` | Add returns `api_key_rejected` if Google refuses the key. An unusable provider response returns `provider_error`. |
| `503` | Google could not verify the key during add or validation (`provider_unreachable`), or project key storage is temporarily unavailable. |

For example, validation can return `200` with
`{"valid":false,"detail":"Google did not accept this key."}`. The frontend shows
that message and stops before POSTing to the collection. A duplicate on the add
endpoint can return `409` with
`{"code":"api_key_duplicate","detail":"This project already uses that key."}`.

The server must keep the key out of logs, exception traces, and returned provider errors.

## Remove a key

`DELETE /api/{user_id}/projects/{project_id}/ai-keys/{key_id}` removes the key identified by
its collection ID. Return `204` after the removal and any required limits update
have taken effect. A missing key or one belonging to another project returns
`404`. The frontend re-reads the collection and settings after success.

## AI request and fallback

1. The backend checks whether the project can call the LLM under its current settings.
   When the cooldown still applies, scheduled work is deferred. A manual request
   returns the existing status response with reason `cooldown` and a `Retry-After`
   header. The user may try again after that time.
2. Without stored project keys, eligible requests use UniFlow's existing shared-key flow.
   With project keys, the backend tries them in order for the requested AI operation.
3. When the project keys cannot serve the operation because of quota, the backend
   applies shared AI limits and checks eligibility under those limits before continuing
   with the shared-key flow. If quota runs out during an operation, any remaining work
   falls back to the existing shared-key flow under the shared limits. A successful
   operation ends with its result. Provider outages, invalid output, and key
   revocation keep the current policy if no other key/model can finish the request.

When the backend switches the project to shared AI limits, it reports
`limits_unlocked: false`. A subsequent settings read must see the reset that
goes with this policy change. When the backend can serve the project with its
keys again, it may return `limits_unlocked: true`. A model-specific quota failure
alone does not change project policy if an eligible key/model can serve the request.
Settings adjustments follow the
[Project Settings contract](./project-settings-api-contract.md).
## Backend environment

Set these variables in `src/backend/.env` or in the backend deployment environment.

| Variable | Value | Purpose |
| --- | --- | --- |
| `PROJECT_BYO_LLM_ENABLED` | `false` by default | Enables storage of project keys and the BYO-LLM runtime when set to `true`. |
| `PROJECT_AI_KEY_ENCRYPTION_KEY` | A Fernet key generated with `Fernet.generate_key()` | Encrypts project Gemini keys before storage and decrypts them when making provider requests. |
| `PROJECT_AI_KEY_HMAC_KEY` | 32 random bytes encoded as 64 hexadecimal characters | Produces the project-scoped HMAC-SHA256 fingerprint used to detect duplicate keys. |
| `AUTH_SECRET` | The deployment's session-signing secret | Signs and verifies the bearer tokens used to authenticate API requests. Startup requires it when BYO-LLM is enabled. |

Use distinct secrets for encryption, fingerprinting and session signing. All
backend instances serving the same deployment must use the same values so they
can read the same stored keys, detect duplicates consistently and verify the
same sessions. The existing `GEMINI_API_KEY_1` through `GEMINI_API_KEY_10`
remain the Gemini credentials for shared-quota requests. Keep these values in
backend configuration.

After the database migration is deployed and verified, set
`PROJECT_BYO_LLM_ENABLED=true` and restart the backend. The standalone
validation endpoint can verify Gemini credentials while project key storage is
disabled. [Backend environment sample](../../src/backend/.env.sample) ·
[SQL Server handoff](./project-byo-llm-database.md)

## Client updates

Add uses the collection returned by POST and reloads Project Settings. Delete
reloads both resources. Deleting the last key restores shared limits. HTTP
errors are displayed by the frontend without falling back to preview data.

For a manager with an active project, the frontend polls the collection every
`VITE_AI_QUOTA_WATCH_SECONDS` seconds while the tab is in the foreground. A transition
from unlocked to locked with the same key IDs triggers a settings refresh and opens
the reset dialog. The preview can simulate this transition when
`VITE_PROJECT_API_KEY_SEED=true`.

### Frontend configuration

For the full HTTP flow, set these values in the frontend environment and restart Vite.

```dotenv
VITE_API_BASE_URL=http://localhost:8000
VITE_PROJECT_API_KEY_API=true
VITE_PROJECT_SETTINGS_API=true
VITE_AI_QUOTA_WATCH_SECONDS=120
```

`VITE_AI_KEY_VALIDATE_API` is optional when the keys flag is on. Enable the full
flow against a deployment that implements the key endpoints and returns the AI
settings specified in the [Project Settings contract](./project-settings-api-contract.md).

<!--
Previous version from Git (63dccd4).

# Project AI Keys API

This contract defines the HTTP interface behind the **Your own AI keys** card on the
project settings screen (BYO-LLM). A manager adds one or more provider keys to a
project so the project's AI work runs on those keys' quota instead of UniFlow's shared
quota.

`Project_Api_Key` in `src/database/schema.sql` holds `(id, project_id, api_key)` with no
unique constraint on `project_id`, so a project may carry several keys. The backend
tries them the way it already rotates `GEMINI_API_KEY_1…_10`: in order, moving to the
next key when one is out of quota, and falling back to UniFlow's shared keys when every
project key is spent.

The frontend uses an in-memory preview while `VITE_PROJECT_API_KEY_API=false`.
The live endpoints require a server that implements this contract.

## Endpoints

| Method | Path                                          | Success                           |
| ------ | --------------------------------------------- | --------------------------------- |
| GET    | `/api/projects/{project_id}/ai-keys`          | `200` with the project's keys     |
| POST   | `/api/projects/{project_id}/ai-keys`          | `201` with the project's keys     |
| DELETE | `/api/projects/{project_id}/ai-keys/{key_id}` | `204` with an empty body          |
| POST   | `/api/ai-keys/validate`                       | `200` with the provider's verdict |

`/api/ai-keys/validate` is deliberately **not** project-scoped: it stores nothing and
reads nothing, so it needs only an authenticated caller. It can therefore be implemented
before the three project routes above.

`project_id` and `key_id` must be positive integers. All three require an
`Authorization: Bearer <token>` header and a caller who **manages** the project.
A missing or invalid token returns `401`, a non-manager `403`, an unknown project or key
`404`. Errors return a JSON object with a human-readable `detail` string and may include
a machine-readable `code`.

Stored keys are write-only. No endpoint ever returns one; responses carry only
`key_hint`.

## The project's keys

GET and a successful POST return the same shape: the whole collection, so one call
refreshes the card after any change.

```json
{
  "project_id": 1,
  "limits_unlocked": true,
  "keys": [
    {
      "id": 4,
      "provider": "gemini",
      "state": "active",
      "key_hint": "AIza…7fQ2",
      "added_at": "2026-12-09T08:12:00Z",
      "quota": {
        "limit": 4000,
        "remaining": 1840,
        "checked_at": "2026-12-09T09:40:00Z"
      }
    },
    {
      "id": 5,
      "provider": "gemini",
      "state": "exhausted",
      "key_hint": "AIza…k90P",
      "added_at": "2026-12-09T08:19:00Z",
      "quota": {
        "limit": 4000,
        "remaining": 0,
        "checked_at": "2026-12-09T09:40:00Z"
      }
    }
  ]
}
```

`keys` is ordered oldest first, which is the order the backend tries them in. An empty
list means the project runs on UniFlow's shared quota.

| Field              | Type           | Meaning                                                                |
| ------------------ | -------------- | ---------------------------------------------------------------------- |
| `limits_unlocked`  | boolean        | Whether this project may currently set AI limits below their defaults. |
| `id`               | integer        | `Project_Api_Key.id`, the path segment DELETE takes.                   |
| `provider`         | string         | Which provider the key belongs to. `gemini` is the only value for now. |
| `state`            | string         | `active`, `exhausted` or `invalid`                                     |
| `key_hint`         | string         | First four and last four characters, joined by `…`.                    |
| `added_at`         | string         | ISO-8601 UTC timestamp.                                                |
| `quota`            | object \| null | `null` when the provider does not report a quota.                      |
| `quota.limit`      | integer        | Requests the key is allowed in the current window.                     |
| `quota.remaining`  | integer        | Requests left, `0` or more. `0` with `state: "exhausted"`.             |
| `quota.checked_at` | string         | When the backend last read the quota.                                  |

### What each key state means

- **`active`** — the key works and has quota left.
- **`exhausted`** — the key is valid but out of quota, so the backend skips it until its
  quota returns.
- **`invalid`** — the provider rejected the key, so the backend no longer tries it.

`limits_unlocked` is `true` while **at least one** key is `active`. When the last active
key runs out, the backend resets this project's `llm_cooldown_minutes` to 30 and
`max_messages_per_llm_run` to 200 (see `trg_Project_EnforceNoApiKeyDefaults` in
`src/database/trigger.sql`) and sets `limits_unlocked` to `false`. It is the single field
the AI usage limits card reads to decide whether its floors apply, so the client never
has to re-derive the rule from the list.

## Add a key

```http
POST /api/projects/1/ai-keys
Content-Type: application/json

{ "api_key": "AIzaSyB0dExampleExampleExampleExample7fQ2" }
```

`api_key` is required, trimmed, and 1–500 characters after trimming — the width of
`Project_Api_Key.api_key`.

**No party here validates the key by its shape.** Google AI Studio issues at least two
shapes: the classic `AIza` key, 39 characters in all, and the newer `AQ.`-prefixed auth
key, which is longer, carries dots, and has no published width. An earlier version of
this contract required `^AIza[A-Za-z0-9_-]{35}$` on both client and server, which
refused every `AQ.` key — a valid key the person had just copied from Google. A key's
shape belongs to the provider and the provider changes it, so neither side may make a
verdict out of it.

What each side checks instead:

- The **client** screens out only what cannot be sent: an empty field, whitespace inside
  the key (the usual broken paste), fewer than 20 characters, characters outside
  `[A-Za-z0-9._-]`, or more than 500. It may _remark_ that a key matches neither shape
  Google is known to issue, but it must not refuse it on that ground.
- The **server** applies the same sendability rules — a client is not a trust boundary —
  and then asks the provider. Only the provider's answer decides whether the key is good:
  that is a `502` with `code: "api_key_rejected"` on this route, and `valid: false` on
  `POST /api/ai-keys/validate`.

The client normalizes before it sends, stripping surrounding whitespace, wrapping
quotes, and a leading `NAME=` from a copied `.env` line. The server receives the key
alone and does not repeat that normalization.

Before storing, the server makes one cheap probe request to the provider so the person
learns straight away whether the key works. The stored key's state reports what that
probe found: `active`, or `exhausted` when the key is good but already out of quota.

| Status | Condition                                                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `201`  | Key stored. Body is the whole collection, the new key last.                                                                                                      |
| `409`  | This project already holds this key. `code: "api_key_duplicate"`. Not stored.                                                                                    |
| `422`  | `api_key` missing, blank, over 500 characters, under 20, or carrying whitespace or characters outside `[A-Za-z0-9._-]`. `code: "api_key_malformed"`. Not stored. |
| `502`  | The provider rejected the key. `code: "api_key_rejected"`. Not stored.                                                                                           |
| `503`  | The provider could not be reached for the probe. Not stored.                                                                                                     |

A project may hold at most **10 keys**, matching the `GEMINI_API_KEY_1…_10` rotation the
backend already runs. An eleventh returns `409` with `code: "api_key_limit"`.

## Check a key

Asks the provider whether one pasted key works, and stores nothing. The client calls
this before it adds a key, so a bad key is named before anything is written, and because
the client cannot answer the question itself: a browser request to Google would leak the
key into page context and is blocked by CORS anyway.

```http
POST /api/ai-keys/validate
Content-Type: application/json

{ "api_key": "AQ.Ab8RN6K…", "provider": "gemini" }
```

`provider` is optional and defaults to `gemini`, the only provider UniFlow supports. Any
other value is a `422` with `code: "provider_unsupported"`.

```json
{
  "valid": true,
  "state": "active",
  "provider": "gemini",
  "key_hint": "AQ.A…6K9f",
  "detail": "This key works.",
  "code": null
}
```

| Field      | Type           | Meaning                                                                  |
| ---------- | -------------- | ------------------------------------------------------------------------ |
| `valid`    | boolean        | Whether the provider recognised the key, quota aside.                    |
| `state`    | string         | `active`, `exhausted` or `invalid`, the same vocabulary as a stored key. |
| `provider` | string         | The provider the probe asked.                                            |
| `key_hint` | string         | First four and last four characters. The response never echoes the key.  |
| `detail`   | string         | One sentence, written for the person, that the client shows as-is.       |
| `code`     | string \| null | `api_key_rejected` when `valid` is false; `null` otherwise.              |

**A key the provider refuses is a `200`, not an error.** It is a fact about the key, and
the client renders it from the body. Only a request that cannot be answered is an error:

| Status | Condition                                                                         |
| ------ | --------------------------------------------------------------------------------- |
| `200`  | The provider answered. Read `valid` and `state`.                                  |
| `401`  | Missing or invalid bearer token.                                                  |
| `422`  | `api_key` not sendable (see the rules above), or an unsupported `provider`.       |
| `502`  | The provider answered something the server cannot read. `code: "provider_error"`. |
| `503`  | The provider could not be reached. `code: "provider_unreachable"`.                |

The cheapest Gemini probe is `GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`
with the key in an `x-goog-api-key` header — it bills no tokens and works for both key
shapes. Map `2xx` to `active`, `429` to `exhausted` (the key authenticated; it is only
out of quota), and `400`/`401`/`403` to `invalid`. **The key must never reach a log**,
including an exception traceback or a provider error message echoed back verbatim.

## When quota runs out while the project is in use

A key that is spent mid-sprint is the normal case, not an edge case, and its consequence
reaches further than the keys card: the moment **no** key of this project is `active`,
the server resets the project's AI limits to what a project on shared quota may hold —
any of `llm_cooldown_minutes`, `auto_extract_interval_minutes` and
`auto_summary_interval_minutes` set under 30 minutes becomes **60**, and
`max_messages_per_llm_run` is capped at 200 (see
[project-settings-api-contract.md](./project-settings-api-contract.md)). A manager who
had set a 5-minute cooldown must be told, not left to infer it from behaviour.

Requirements this places on the server:

- `GET /api/projects/{project_id}/ai-keys` reports **current** `state` and `quota`.
  `quota.checked_at` says how current. A cached answer that still claims `active` keeps
  the client from ever noticing.
- `limits_unlocked` flips to `false` in the same response that reports the last `active`
  key as `exhausted`, so one read tells the whole story.

What the client does with it:

- A manager's open tab re-reads the keys endpoint every
  `VITE_AI_QUOTA_WATCH_SECONDS` seconds (`0` turns it off) through `useAiQuotaWatch`,
  app-wide rather than only on the settings screen.
- On the transition `limits_unlocked: true → false` **with an unchanged key list**, it
  refetches the project settings and opens a dialog telling the manager the limits were
  reset. An unchanged list is what distinguishes a drained key from a manager removing
  one: a removal has its own, expected consequence, which the card already states.
- Members are not polled: they can neither change these limits nor add a key.

**Known gaps for the backend/DB side.** `trg_Project_EnforceNoApiKeyDefaults` differs
from this contract twice over, and closing both belongs with the backend work on these
endpoints:

1. It fires only when the project holds **no key rows at all**, while this contract
   resets when **no key is active**. A key that is in the table but out of quota
   therefore does not trigger the database reset yet.
2. It writes 1440 for an interval under 30 and 30 for the cooldown, where this contract
   writes 60 for either.

## Remove a key

```http
DELETE /api/projects/1/ai-keys/5
```

`204` on success. Removing a key the project does not hold returns `404`.

Removing the **last** key resets the project's AI limits to their defaults, which the
database already does on delete. Clients must therefore refetch the project settings
after a successful DELETE.

## Client integration

| Concern        | Where                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Typed client   | `src/frontend/src/services/api/projectApiKey.ts`                                                             |
| Wire shapes    | `src/frontend/src/services/api/dto/projectApiKey.dto.ts`                                                     |
| Preview        | `src/frontend/src/services/api/projectApiKey.mock.ts`                                                        |
| Feature flag   | `VITE_PROJECT_API_KEY_API` in `src/frontend/.env.example`                                                    |
| Check endpoint | `validateApiKey` in the same client, flag `VITE_AI_KEY_VALIDATE_API`                                         |
| Prototype data | `VITE_PROJECT_API_KEY_SEED=true` fills the preview with one key of every state, for the offline UI prototype |
| UI             | `src/frontend/src/features/project-settings/ApiKeySection.tsx`                                               |

A successful POST or DELETE invalidates both `queryKeys.projectApiKeys(projectId)` and
`queryKeys.projectSettings(projectId)`, because the stored limits move with the keys.
-->
