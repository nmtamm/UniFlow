# BYO-LLM SQL Server handoff

The backend flag `PROJECT_BYO_LLM_ENABLED` defaults to false. The database team
owns the SQL changes, data backfill and deployment. Enable the backend flag only
after the schema below is deployed and verified.

## Required schema

| Table | New columns | Purpose |
| --- | --- | --- |
| `Project` | `ai_limits_unlocked BIT NOT NULL DEFAULT 0`, `ai_key_revision BIGINT NOT NULL DEFAULT 0` | Current interval policy and key-collection revision |
| `Project` | `ai_run_token VARCHAR(36)`, `ai_run_expires_at DATETIME2(6)`, `ai_run_called_at DATETIME2(6)`, `last_llm_run_at DATETIME2(6)` | Nullable cross-worker run ownership, cooldown and crash recovery |
| `Project` | `summary_cursor_time DATETIME2(6)`, `summary_cursor_id BIGINT`, `extract_cursor_time DATETIME2(6)`, `extract_cursor_id BIGINT` | Nullable message checkpoints, independent of scheduler timestamps |
| `Project` | `summary_retry_at DATETIME2(6)`, `extract_retry_at DATETIME2(6)` | Nullable automatic retry times |
| `Project_Api_Key` | `key_ciphertext VARBINARY(1024)`, `key_fingerprint BINARY(32)`, `key_hint NVARCHAR(9)` | Fernet ciphertext, project-scoped HMAC-SHA256 and a masked display hint |
| `Project_Ai_Model_Retry` | `key_id INT`, `model NVARCHAR(128)`, `retry_at DATETIME2(6)` | Required columns and primary key on `(key_id, model)` |

- Keep existing project and key IDs. Make the legacy `api_key` column nullable or
  retire it after backfill. The backend inserts only encrypted credentials and
  their masked metadata. A unique index on `(project_id, key_fingerprint)` must
  reject duplicates. The index may be filtered during migration where fingerprints
  are still nullable.
- Use a foreign key from `Project_Ai_Model_Retry.key_id` to `Project_Api_Key.id`
  with delete cascade. Project deletion should continue to remove its keys.
- Seed the new cursor times from the matching latest summary or extraction
  timestamp, with cursor IDs null. Seed `last_llm_run_at` from the later non-null
  legacy timestamp. Backend writes UTC timestamps. Telegram uses its ingestion ID
  after the first new checkpoint. Discord uses UTC time and the message ID.
- Check for projects with duplicate or more than ten legacy credentials before
  backfill. Coordinate with the backend team to encrypt valid legacy credentials
  with the deployment secrets, verify the generated hints and fingerprints, and
  then remove the plaintext. If there are no legacy credentials, the new
  metadata columns can be required immediately. The runtime rejects incomplete
  rows rather than reading from the plaintext column.

## Triggers and transaction contract

- Retire the legacy behavior in `trg_Project_EnforceNoApiKeyDefaults` and
  `trg_Project_Api_Key_AfterDeleteResetDefaults`. They use row presence and can
  write the legacy 1,440-minute interval and 30-minute cooldown. The backend
  applies the shared policy and settings reset in one transaction under the
  project row lock. Preserve a single source for the reset rules.
- Update `trg_Project_Scheduler_ServiceBroker` to compare the inserted and
  deleted scheduling values. Publish actual changes to cadence, cooldown,
  enable flags, and latest run times. Lease heartbeats, cursor updates, and
  unrelated writes should not enqueue reschedule events. Preserve the existing
  Summary and Extraction status queues.
- Verify a failed batch rolls back both output rows and its cursor. Verify that
  x-locking or deleting a project cannot leave orphan model retry rows. Normalize
  imported shared-policy projects that violate the current settings floors before
  enabling the feature.

## Backend activation and rollback

Set distinct secret values for `PROJECT_AI_KEY_ENCRYPTION_KEY` (a Fernet key) and
`PROJECT_AI_KEY_HMAC_KEY` (32 random bytes encoded as hexadecimal), and a
deployment-specific `AUTH_SECRET` for signed sessions. Restart with
`PROJECT_BYO_LLM_ENABLED=true` after the database handoff passes. The standalone
validation route can verify keys before collection storage is enabled.

Stage the backend with a test project and a separate shared-key test project.
Enable the frontend key and settings flags after verifying the REST responses.
For rollback, disable the frontend key flag, stop automated dispatch, and have
the database team return affected projects to shared-policy settings before
running the backend with the feature disabled. Preserve encrypted key data for
reactivation.
