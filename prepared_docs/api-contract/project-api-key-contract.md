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
