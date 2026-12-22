# BYO-LLM SQL Server handoff

The SQL Server team owns the schema, data migration, trigger changes and
deployment checks for project-owned Gemini keys. The Python repositories
already issue parameterized SQL directly. The database deliverables are changes
to the fresh-install scripts, an upgrade path for existing databases, and the
SQL Server verification below. Keep `PROJECT_BYO_LLM_ENABLED=false` until that
handoff passes.
[Project AI Keys API](./project-api-key-contract.md) ·
[Project Settings API](./project-settings-api-contract.md)

## 1. Schema to ship

Add the following columns to `dbo.Project`. All timestamps represent UTC and are
stored without a timezone offset. Nullable columns start as `NULL` unless the
migration backfills them.

| Column | SQL Server definition | Used for |
| --- | --- | --- |
| `ai_limits_unlocked` | `BIT NOT NULL DEFAULT (0)` | Whether the project can use the shorter AI intervals |
| `ai_key_revision` | `BIGINT NOT NULL DEFAULT (0)` | Collection version, incremented on each successful key add or delete |
| `ai_run_token` | `VARCHAR(36) NULL` | UUID string identifying the worker's current run |
| `ai_run_expires_at` | `DATETIME2(6) NULL` | Lease expiry shared by summary and extraction |
| `ai_run_called_at` | `DATETIME2(6) NULL` | Provider activity recorded during the current lease for crash recovery |
| `last_llm_run_at` | `DATETIME2(6) NULL` | Last recorded provider activity across both operations, used for cooldown |
| `summary_cursor_time`, `extract_cursor_time` | `DATETIME2(6) NULL` each | Time component of each operation's committed message checkpoint |
| `summary_cursor_id`, `extract_cursor_id` | `BIGINT NULL` each | ID component of each operation's committed message checkpoint |
| `summary_retry_at`, `extract_retry_at` | `DATETIME2(6) NULL` each | Next retry time for the corresponding enabled automation |

Preserve `dbo.Project_Api_Key.id` as an `INT IDENTITY` primary key and
`project_id` as an `INT NOT NULL` foreign key with `ON DELETE NO ACTION`.
The existing project delete trigger removes the project's keys explicitly.
The key list and runtime preference order use ascending `id`, so preserve IDs
during backfill. [Current schema](../../src/database/schema.sql) ·
[Project delete trigger](../../src/database/trigger.sql#L643)

| New column in `dbo.Project_Api_Key` | Final definition | Value written by the backend |
| --- | --- | --- |
| `key_ciphertext` | `VARBINARY(1024) NOT NULL` | Fernet ciphertext returned by `KeyProtection.protect` |
| `key_fingerprint` | `BINARY(32) NOT NULL` | Raw HMAC-SHA256 bytes over the ASCII string `<project_id>:<key>`, using the deployment HMAC secret |
| `key_hint` | `NVARCHAR(9) NOT NULL` | First four and last four characters joined by `…` |

Require a unique index on `(project_id, key_fingerprint)`. A filtered version
with `WHERE key_fingerprint IS NOT NULL` can enforce uniqueness while legacy rows
are being converted. For the final schema, omit legacy `api_key` or make it
nullable and clear all existing plaintext values. The backend's INSERT omits
that column. The ten-key cap is enforced under the project lock, so any
administrative import must check the same cap.
[Key protection](../../src/backend/app/services/ai/key_crypto.py) ·
[Key repository](../../src/backend/app/services/ai/key_repository.py)

Create one retry row per key and model. The retry FK cascades when the key is
deleted, including keys removed by the project delete trigger.

```sql
CREATE TABLE dbo.Project_Ai_Model_Retry (
    key_id INT NOT NULL,
    model NVARCHAR(128) NOT NULL,
    retry_at DATETIME2(6) NOT NULL,
    CONSTRAINT PK_Project_Ai_Model_Retry PRIMARY KEY (key_id, model),
    CONSTRAINT FK_Project_Ai_Model_Retry_Key FOREIGN KEY (key_id)
        REFERENCES dbo.Project_Api_Key (id) ON DELETE CASCADE
);
```

## 2. Transactions the schema must support

The backend starts a short SQL transaction and takes `UPDLOCK, HOLDLOCK` on the
project row before changing policy, keys or run state. Use that same lock order
for administrative writes that touch those fields and then their dependent rows.
Message retrieval and Gemini calls happen between transactions.
[Project repository](../../src/backend/app/services/projects/repository.py) ·
[Run repository](../../src/backend/app/services/ai/run_repository.py)

| Operation | Required database behavior |
| --- | --- |
| Add or remove a key | Serialize the duplicate and count checks with insertion, or the key deletion with the remaining-key check. Commit the collection and revision together. A first key unlocks the policy. Deleting the last key resets it to shared limits in the same transaction. |
| Claim, renew or recover a run | Both AI operations share one lease per project. A claim sets the operation status to `processing` and stores a token with a 120-second expiry. Heartbeat extends the expiry. Run writes require the matching token and an unexpired lease. A later claim can recover an expired lease and carry its recorded provider activity into `last_llm_run_at` before checking cooldown. |
| Snapshot keys and record quota | Read the revision with the ordered keys and retry deadlines. Upsert quota by `(key_id, model)` for a key that still belongs to the project. Only deadlines after the current UTC time affect selection. |
| Switch to shared quota | Check the lease and the expected key revision before resetting settings or reserving a shared dispatch. A changed revision forces the backend to read the collection again. A successful project-key batch can unlock limits if that key still belongs to the project. |
| Commit a batch | Write the `Summary` row or the extraction candidates and their resources using the same transaction as the operation's cursor update. A valid extraction with zero tasks still advances the cursor. If writing any output or the cursor fails, roll back that batch. Earlier committed batches remain available. |
| Finish or defer | Finish updates status and normally the operation's existing latest-run timestamp. An idle deferral with a retry deadline leaves the latest-run timestamp in place. Finish records provider activity when available, clears the lease and stores the retry deadline only for an enabled automation. For an enabled operation, scheduling uses its retry deadline when set, then falls back to its latest-run time plus interval, or runs immediately when neither is set. |

The legacy `latest_summarization_time` and `latest_extraction_time` feed
scheduling. The new cursor columns track which messages were committed.
Telegram uses `Telegram_Message.id` in ingestion order once a cursor ID is
available. The first read with only a backfilled time uses the legacy timestamp
cutoff. Discord orders by UTC message time and uses the message ID to break ties.
[Message readers](../../src/backend/app/services/messaging/service.py) ·
[Telegram batch query](../../src/backend/app/services/messaging/repository.py)

## 3. Triggers and Service Broker

- Remove `trg_Project_EnforceNoApiKeyDefaults` and
  `trg_Project_Api_Key_AfterDeleteResetDefaults` from the fresh-install
  `trigger.sql` and drop them in the existing-database migration. The backend
  applies shared limits from the saved policy flag. The key repository also
  uses `DELETE ... OUTPUT DELETED.id` without `INTO`, which SQL Server rejects
  when the target table has an enabled DELETE trigger.
  [SQL Server OUTPUT clause](https://learn.microsoft.com/en-us/sql/t-sql/queries/output-clause-transact-sql/)
- Keep `trg_Project_DeleteDependents` deleting project keys. The new FK handles
  retry rows. Keep existing Summary and Extraction status triggers, payloads and
  queues so status changes still reach their listeners.
- Patch `trg_Project_Scheduler_ServiceBroker` in the fresh script and apply its
  revised trigger definition to existing databases. Preserve INSERT and DELETE
  events and the JSON fields `project_id` and `operation`. For UPDATE, compare
  each row's `inserted` and `deleted` values for
  `auto_summary_enabled`, `auto_extract_enabled`,
  `auto_summary_interval_minutes`, `auto_extract_interval_minutes`,
  `llm_cooldown_minutes`, `latest_summarization_time`,
  `latest_extraction_time`, `reminder_interval_minutes` and
  `latest_reminder_time`. The existing `EXISTS (SELECT i....)` predicate
  produces an event for every update. A correlated
  `EXISTS (SELECT i.<fields> EXCEPT SELECT d.<fields>)` detects actual changes,
  including transitions to or from `NULL`. The AI worker re-reads retry deadlines
  from SQL after each scheduled attempt. Lease, cursor, quota bookkeeping,
  status-only and other unrelated updates can stay off the scheduler queue.
  [Existing Broker triggers](../../src/database/service_broker.sql#L129) ·
  [SQL Server EXCEPT semantics](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/set-operators-except-and-intersect-transact-sql)

## 4. Existing-database migration and activation

1. **Prepare.** Keep the backend flag off, take a restorable backup and pause
   project AI runs and key writes during cutover. Check for duplicate normalized
   keys within a project and projects with over ten legacy rows. Resolve those
   cases before enforcing uniqueness or the cap. Report project IDs and counts
   without putting credential values in migration output.
2. **Expand.** Add the `Project` columns and retry table. Add the protected key
   columns as nullable for backfill. Retire the two reset triggers before
   normalizing settings. Apply the scheduler trigger patch against the existing
   Service Broker objects. On a fresh database install schema, triggers and the
   full Broker script in that order. On an existing database update the affected
   trigger directly, because the full Broker script creates queues and services.
3. **Backfill.** Copy `latest_summarization_time` into `summary_cursor_time`
   and `latest_extraction_time` into `extract_cursor_time` for legacy projects.
   Leave both cursor IDs null and seed `last_llm_run_at` with the later non-null
   timestamp, or null when both are null. Initialize policy and revision to
   zero, and leave new leases and retry deadlines empty. Apply this backfill once
   to the legacy data so rerunning deployment cannot rewind live checkpoints.
   Normalize projects under the shared policy using the backend reset rules.
   Cadences below 30 minutes become 60, cooldowns below 30 minutes become 60
   capped by the shortest enabled cadence, and existing higher cooldowns are
   also capped when they exceed an enabled cadence. With both automations off,
   only a cooldown below 30 is reset to 60. Cap the message limit at 200.
   [Shared policy implementation](../../src/backend/app/services/projects/ai_policy.py)
4. **Convert credentials.** Coordinate with the backend team to trim and
   validate legacy key format and run `KeyProtection.protect(project_id, key)`
   with the deployment secrets. Update each row by its existing ID using bound
   parameters. Verify decryption, fingerprints, hints and row counts before
   clearing plaintext. Gate activation on all three protected fields being
   populated, uniqueness being enforced, and legacy plaintext being cleared or
   the column dropped. Backups taken before conversion still contain legacy
   credentials and need restricted access.
5. **Activate.** Configure the same `PROJECT_AI_KEY_ENCRYPTION_KEY` (Fernet key),
   `PROJECT_AI_KEY_HMAC_KEY` (32 random bytes encoded in hex) and deployment
   `AUTH_SECRET` on all backend instances. Restart the staging backend with
   `PROJECT_BYO_LLM_ENABLED=true` against the migrated database. Startup probes
   the required columns and checks for missing protected fields. Run the SQL
   Server checks below and verify the real key and settings endpoints before enabling
   `VITE_PROJECT_API_KEY_API` and `VITE_PROJECT_SETTINGS_API`. The standalone
   validation endpoint can run before storage is enabled.

For rollback, disable the frontend key flag, drain active AI runs and pause
dispatch while normalizing projects to shared policy. Keep the protected
credentials and their deployment secrets, then restart with the backend flag
off. Before reactivating, reconcile the message checkpoints if the legacy path
ran while the flag was off. A stale BYO checkpoint can replay messages processed
during rollback.

## 5. SQL Server acceptance checks

Use an isolated database with a project-owned-key project and a shared-key
project. The existing Python regression tests use fake persistence and provider
responses. Check the database behaviors below against SQL Server.
[Backend regression tests](../../src/backend/tests/test_unit_project_byo_llm.py)

| Check | Expected result |
| --- | --- |
| Fresh install and populated upgrade | Backend starts with the flag on. Legacy IDs survive. Test projects with both legacy timestamps null, either timestamp alone, and both set. Cursor times and cooldown seed follow step 3. Reapplying the upgrade leaves live checkpoints intact. |
| Key insert and delete | Add a protected key while omitting `api_key`. Delete it through the API to exercise `OUTPUT DELETED.id`. Its retry rows disappear. Deleting a project removes all its keys and retry rows through the existing delete path. |
| Concurrent key changes | Two concurrent adds of the same key to one project produce one row. The same key can be added to two projects. Two concurrent adds at nine keys leave exactly ten. Last-key delete increments revision and resets settings in one commit. An older key snapshot cannot trigger a shared-policy reset after the revision changes. |
| Lease and cooldown | Race summary and extraction for one project using separate connections. Only one gets a valid token. After expiry, the old token cannot renew or commit. After recorded provider activity, the next worker observes the shared cooldown. |
| Atomic output and cursor | Force a batch write failure after an output row is inserted and verify output and cursor both roll back. Retry and verify the failed batch resumes from the previous checkpoint. Check empty extraction, Discord messages sharing a timestamp, and Telegram ingestion order after the first timestamp-only read. |
| Scheduler and status queues | Exercise multi-row updates with changed and unchanged settings, including a latest-run value changing from `NULL`. Scheduler payloads include only affected projects. Heartbeats, cursor writes and identical settings writes generate no scheduler event. Summary and Extraction status transitions still reach their respective queues. Verify a deferred automation resumes at its persisted retry deadline. |
