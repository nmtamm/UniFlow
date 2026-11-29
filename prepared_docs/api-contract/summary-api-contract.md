# AI Summary REST API

Implements the HTTP, polling, asynchronous background execution, and persistence portion of the AI Summary feature.
Message ingestion, AI inference, and frontend integration are decoupled. This API does not create or update tasks on the Kanban board.

---

## 1. Endpoints Overview

| Method | Path | Status | Behavior |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/projects/{project_id}/summary` | 200 | Read the project's current latest summary without fetching messages or calling AI. |
| `GET` | `/api/projects/{project_id}/summary/checkpoints` | 200 | Retrieve all historical summary checkpoints in chronological order for carousel navigation. |
| `GET` | `/api/projects/{project_id}/summary/status` | 200 | Check background summarization job status (`idle`, `processing`, `completed`, `failed`). Used for frontend polling. |
| `POST` | `/api/projects/{project_id}/summarize` | 202 | Trigger asynchronous summarization in background. Writes result to `[Summary]` table; does **NOT** return summary body directly. |
| `GET` | `/api/projects/{project_id}/summary/settings` | 200 | Get project AI summary configuration (Auto-summary switch, min interval, min new messages). |
| `PUT` | `/api/projects/{project_id}/summary/settings` | 200 | Update project AI summary configuration. |

`project_id` is the positive integer primary key in table `[Project]`. An invalid or missing project returns `404`.

---

## 2. Asynchronous Flow & Polling Contract

1. **Triggering**: Client calls `POST /api/projects/{project_id}/summarize`.
2. **Immediate Response**: Backend initiates a background summarization task and immediately responds with `202 Accepted`:
   ```json
   {
     "status": "processing",
     "message": "Summarization task scheduled in background.",
     "project_id": 1
   }
   ```
3. **Status Polling**: Frontend polls `GET /api/projects/{project_id}/summary/status` (e.g. interval 2–3s) while status is `processing`.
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
   - `failed`: Job encountered an error (e.g., rate limit, network timeout).
4. **Fetching Content**: When status reaches `completed`, frontend refreshes `GET /api/projects/{project_id}/summary/checkpoints` and displays the latest checkpoint in the carousel.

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

- `auto_summary_enabled` (`bool`): Toggle switch whether background workers/crawlers are allowed to auto-summarize when thresholds are met. **Default: `false` (never)**.
- `min_time_minutes` (`int >= 0`): Minimum minutes between two automatic summaries (cooldown).
- `min_messages` (`int >= 1`): Minimum number of new messages required to trigger a summary generation.

---

## 5. Database Schema Requirements for Database Team

> [!IMPORTANT]
> The backend application currently uses an **in-memory fallback** for project summary settings (`_project_settings`) and job statuses to avoid performing unapproved DDL/DML migrations against production SQL Server.
>
> Sample database code is provided in [summary_repository.py](file:///d:/MAIN%20QUEST%2005%20-%20Software%20Elements/CS300_Project/src/backend/app/services/summary_repository.py) as commented code blocks.

### Recommended DDL for Database Team:

```sql
-- 1. Ensure [Summary] table has the required columns:
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'Summary')
BEGIN
    CREATE TABLE [dbo].[Summary] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [project_id] INT NOT NULL FOREIGN KEY REFERENCES [dbo].[Project]([id]),
        [checkpoint] DATETIME NOT NULL,
        [summary] NVARCHAR(MAX) NOT NULL,
        [created_at] DATETIME DEFAULT GETUTCDATE()
    );
    CREATE INDEX [IX_Summary_ProjectId_Checkpoint] ON [dbo].[Summary]([project_id], [checkpoint] DESC);
END;

-- 2. Create [SummarySettings] table for per-project auto-summary configuration:
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SummarySettings')
BEGIN
    CREATE TABLE [dbo].[SummarySettings] (
        [project_id] INT PRIMARY KEY FOREIGN KEY REFERENCES [dbo].[Project]([id]),
        [auto_summary_enabled] BIT NOT NULL DEFAULT 0,
        [min_time_minutes] INT NOT NULL DEFAULT 30,
        [min_messages] INT NOT NULL DEFAULT 10,
        [updated_at] DATETIME DEFAULT GETUTCDATE()
    );
END;
```

---

## 6. Error Codes

| Status | Meaning |
| :--- | :--- |
| 404 | Project does not exist. |
| 409 | Another summarization job is actively running for this project. |
| 413 | Message delta exceeds max token context window. |
| 422 | Invalid request payload or parameter format. |
| 429 | Cooldown active or LLM rate limit exceeded. |
| 500 | Unexpected internal server error. |
