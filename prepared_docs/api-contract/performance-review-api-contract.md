# Performance Review REST API Contract

Defines the HTTP API contract, expected business logic, and current frontend/backend placeholders for the **Performance Review** module (`5-screen` workflow: Cycles Overview, Create Cycle Modal, Member Execution Workspace, Manager Tracking & Calibration, and Final Performance Report).

All endpoints are project-scoped under `/api/projects/{project_id}/performance-cycles`, where `project_id` is the positive integer primary key in `[Project]`.

## Deadline handoff for database review

The team database update is pending review. The backend contains the final UTC datetime logic. The database connection inside the Performance Review repository is commented out pending approval. With no injected connection factory, the repository returns HTTP 503 with a pending-review message. Other project and authorization repositories still use their existing database connections.

`VITE_PERFORMANCE_REVIEW` defaults to `false`, including when unset. In this mode, only the Performance Review API adapter and its member picker use an in-memory preview. The current signed-in account and two sample members form the preview team. Cycles are isolated by project, and changes survive navigating between screens within the same browser session. Reloading clears preview data. Other features keep their existing transports.

The preview supports creating cycles, listing, tracking, deadline extension, skipping, review drafts/submissions, calibration and Markdown export. AI output is sample text and reminder results are simulated counts. Preview reminders do not send Discord messages or create real Inbox notifications. PDF and DOCX exports require the real API and return an explicit unsupported-preview error here. New preview cycles start with no task evidence. These preview checks cover frontend state and transport routing. Real evidence queries, permissions, notification delivery and document exports require integration testing against the completed database.

| File and line | Database handoff |
| --- | --- |
| `src/database/schema.sql:195-206, 373-466` | **Implemented in repo SQL.** Defines `deadline DATETIME2(0) NOT NULL` (UTC), all 5 Performance Review tables with `ON DELETE CASCADE`, and `'performance_review_reminder'` in `[Notification].CK_Notification_Event`. Pending deployment to the live team database only. |
| `src/database/trigger.sql:450-495` | **Implemented in repo SQL.** `trg_Performance_Cycle_Reminder_Notification` creates one shared `[Notification]` and unread `[Notification_User]` rows per reminder batch. Pending deployment to the live team database only. |
| `src/database/service_broker.sql:358-441` | **Implemented in repo SQL & active on local DB.** Creates `[//UniFlow/PerformanceReviewScheduler]` message type, contract, `dbo.UniFlowPerformanceReviewSchedulerQueue`, sender/receiver services, and trigger `trg_Performance_Cycle_Scheduler_ServiceBroker` on `[Performance_Cycle]` (`AFTER INSERT, UPDATE, DELETE`) to emit cycle `deadline`/`status` change events. |
| `src/backend/app/services/performance_review/scheduler.py` | `PerformanceReviewScheduler` (`APScheduler` `AsyncIOScheduler`, UTC) is started in `src/backend/app/main.py` lifespan. It runs a 1-minute sweep and exact-minute deadline jobs (synced via Service Broker in `listener.py`) to transition expired `peer_reviewing` cycles to `manager_reviewing`. While the DB handoff is pending (HTTP 503), sweeps skip cleanly without blocking startup. |
| `src/backend/app/services/performance_review/listener.py` | Active `PerformanceReviewSchedulerListener` worker started in `src/backend/app/main.py` lifespan. Listens on `dbo.UniFlowPerformanceReviewSchedulerQueue` via `get_db_connection()` and updates `PerformanceReviewScheduler` jobs on `[Performance_Cycle]` changes. |
| `src/backend/app/services/performance_review/repository.py:89` | Uncomment the import of `get_db_connection`. |
| `src/backend/app/services/performance_review/repository.py:91` | Uncomment `factory = get_db_connection` and remove the pending-review `raise` on line 92. This enables the final repository SQL for all Performance Review operations. |
| `src/backend/app/services/performance_review/repository.py:110` | Final `_cycle_deadline_for_storage` converts timezone-aware input to UTC, at minute precision, for SQL Server. Both create and extend call this method. |
| `src/backend/app/services/performance_review/repository.py:262` | `_advance_expired_cycles_cursor` transitions expired `peer_reviewing` cycles using UTC minute precision; reads attach UTC to the stored datetime. |
| Existing team database | The database owner must convert the column and legacy data together. A legacy date expires at 23:59 Vietnam time, equivalent to 16:59 UTC on the same date. Apply this conversion once, coordinate with backend deployment and prevent old-backend writes during conversion. No migration script is retained. |

### Activation and removal of the temporary preview

1. Proofread this contract and update every target database with the final schema (`schema.sql`), triggers (`trigger.sql`), Service Broker objects (`service_broker.sql`), and UTC data conversion. Verify existing deadline values after conversion.
2. Uncomment the repository connection lines (`repository.py:90-91`) and remove the pending-review exception (`repository.py:92`). Start the updated backend.
3. Set `VITE_PERFORMANCE_REVIEW=true` in the frontend environment and restart Vite, or rebuild the production frontend. Run create, list, tracking and extension checks against the actual team database. A request of `2026-12-20T14:35:00+07:00` must return `2026-12-20T07:35:00Z`. A deadline of `2026-12-21T00:15:00+07:00` must return `2026-12-20T17:15:00Z`. Reload the page and confirm the selected local minute is preserved. Legacy deadlines must still display as 23:59 Vietnam time.
4. Verify manager/member access, evidence tasks, draft/submit, skips, publishing, reminders/Inbox delivery and PDF/DOCX/Markdown exports with the real backend.
5. Once integration checks pass, the temporary VITE mode can be removed. Delete `performanceReview.mock.ts`, remove preview branches and imports from `performanceReview.ts`, and make the member picker call `listMembers` directly again. Remove `VITE_PERFORMANCE_REVIEW` from environment examples and deployed configuration, and update the mode-specific tests. Keep the final UTC backend and SQL definitions.

The entry point is `src/frontend/src/services/api/performanceReview.ts:17`. The preview state is in `src/frontend/src/services/api/performanceReview.mock.ts`. The environment example is `src/frontend/.env.example:14`. Earlier full-precision SQL checks used a disposable database and do not certify deployment to the team database.

---

## 1. Required Endpoints

| Method | Path | Role | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/projects/{project_id}/performance-cycles` | Manager, Member | List performance review cycles in the project (auto-transitions expired cycles to `manager_reviewing`; hides cycles with 0 assignments from non-manager members). |
| `POST` | `/api/projects/{project_id}/performance-cycles` | Manager only | Create and launch a new review cycle with peer assignments and metrics (schedules exact-minute deadline transition). |
| `DELETE` | `/api/projects/{project_id}/performance-cycles/{cycle_id}` | Manager only | Permanently delete a review cycle and cascade-remove all reviewees, peer assignments, task weights, and reminders. |
| `PATCH` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/deadline` | Manager only | Extend the cycle deadline and/or skip specific pending reviewers. |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/skip-pending` | Manager only | Skip pending reviewers and advance the cycle to `manager_reviewing`. |
| `GET` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/tracking` | Manager, Member | Return full cycle tracking snapshot (reviewees, tasks, self/peer/manager reports). |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reminders` | Manager only | Record pending self/peer reminder targets. In-app delivery requires the SQL changes in §2.5. |
| `PATCH` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/weights` | Manager, Member | Update task scope weight (`light` / `normal` / `heavy`) for `self` or `manager`. |
| `PUT` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviews/{kind}` | Member | Upsert (`save draft` or `submit`) a `self` or `peer` Markdown review. |
| `PUT` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/draft` | Manager only | Save a manager evaluation draft (`manager_markdown` and optional `final_rating`) during `manager_reviewing` without setting `is_calibrated = 1`. |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/publish` | Manager only | Finalize and save official rating (`1–5`) and manager evaluation report for one reviewee (`>= 50` non-whitespace chars). |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/complete` | Manager only | Finalize the entire cycle and transition its status from `manager_reviewing` to `completed` once all non-excluded reviewees are calibrated. |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/ai/report` | Manager, Member | Generate a new Markdown draft or polish an existing draft via LLM. |
| `GET` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/export` | Manager, Member | Export finalized evaluation (`?format=pdf\|docx\|markdown`) as a file download (`Blob`). |

---

## 2. Endpoint Contracts (Request & Response)

### 2.1 List Cycles — `GET /api/projects/{project_id}/performance-cycles`
Returns `ReviewCycle[]`:
```json
[
  {
    "id": "cycle-q3-2026",
    "projectId": 1,
    "name": "Q3 2026 Performance Review",
    "timeSpan": "01/07/2026 – 30/09/2026",
    "startDate": "2026-07-01",
    "endDate": "2026-09-30",
    "deadline": "2026-10-07T07:35:00Z",
    "status": "peer_reviewing",
    "targetCount": 4,
    "memberSubmitted": false,
    "hasPending": true
  }
]
```
Allowed `status` values: `"peer_reviewing" | "manager_reviewing" | "completed"`.

**Visibility & lifecycle rules:**
- **Automatic deadline transition:** Before returning cycles (and continuously via `PerformanceReviewScheduler` using `APScheduler` `AsyncIOScheduler`, kept in sync with `[Performance_Cycle]` changes via Service Broker `listener.py`), any cycle in `peer_reviewing` whose UTC `deadline <= now` is transitioned to `manager_reviewing`.
- **100% submitted before deadline (`Ready for manager review`):** When all active reviewees and peer assignments are submitted (`hasPending: false`) before `deadline`, the cycle stays in `peer_reviewing` so members can still edit until the deadline or until the manager advances it to `manager_reviewing`.
- **Member visibility:** Non-manager members only receive cycles where they are an included reviewee (`excluded = 0`) or assigned as a peer reviewer. Cycles with `0` assignments for that member are hidden from Screen 1.

### 2.2 Create Cycle — `POST /api/projects/{project_id}/performance-cycles`
Request body (`CreateCycleInput`):
```json
{
  "name": "Q3 2026 Performance Review",
  "preset": "q3",
  "startDate": "2026-07-01",
  "endDate": "2026-09-30",
  "deadline": "2026-10-07T14:35:00+07:00",
  "metrics": ["completion_rate", "on_time_rate", "calibrated_points"],
  "assignments": [
    { "revieweeId": "12", "peerIds": ["15", "18"], "excluded": false }
  ]
}
```
Response: `201 Created` / `200 OK` returning the created `ReviewCycle`.

`startDate` and `endDate` use `YYYY-MM-DD`. The API accepts a deadline with an ISO 8601 timezone offset, stores it at minute precision, and returns it in UTC. Date-only deadlines from older clients are interpreted as 23:59 Vietnam time (UTC+07:00) on that date.

**Validation rules (`400` / `422`):**
- At least one non-excluded reviewee (`excluded: false`) is required.
- The project manager (`caller_id` or any user with `manager` role) cannot be assigned in `peerIds`.
- `deadline` must be `>= (endDate + 1 day) 00:00` (`+07:00`) and strictly `> now` at minute precision.

### 2.2.1 Delete Cycle — `DELETE /api/projects/{project_id}/performance-cycles/{cycle_id}`
Manager-only endpoint (`403 Forbidden` for non-managers, `404 Not Found` if the cycle does not exist in `project_id`). Permanently deletes the cycle row in `[Performance_Cycle]`, cascading to `[Performance_Reviewee]`, `[Performance_Peer_Assignment]`, `[Performance_Task_Weight]`, and `[Performance_Cycle_Reminder]` via `ON DELETE CASCADE`, and cancels any pending `PerformanceReviewScheduler` job for that cycle.

Response (`200 OK`):
```json
{ "deleted": true, "cycleId": "cycle-q3-2026" }
```

### 2.3 Resolve Deadline / Skip Pending
- **`PATCH .../deadline`** (`ResolveDeadlineInput`):
  ```json
  { "extendedDeadline": "2026-10-14T16:59:00Z", "skippedReviewerIds": ["rev-1"] }
  ```
- **`POST .../skip-pending`**:
  ```json
  { "reviewerIds": ["rev-1", "rev-2"] }
  ```
Both return the updated `ReviewCycle`.
`extendedDeadline` uses the same format and date-only compatibility rules as `deadline`.

### 2.4 Get Cycle Tracking — `GET /api/projects/{project_id}/performance-cycles/{cycle_id}/tracking`
Returns `CycleTrackingSnapshot`:
```json
{
  "cycle": { "...": "ReviewCycle" },
  "reviewees": [
    {
      "id": "12",
      "name": "Doan Tuan Anh",
      "excluded": false,
      "status": "normal",
      "tasksCount": 4,
      "hasSubmittedSelf": true,
      "peers": ["15", "18"],
      "peersSubmittedCount": 1,
      "defaultPoints": 8,
      "selfCalibratedPoints": 9,
      "isCalibrated": false,
      "stats": { "completion": "95%", "onTime": "90%" },
      "tasks": [
        {
          "id": 101,
          "title": "Design responsive Kanban column interactions",
          "status": "On-Time",
          "selfWeight": "heavy",
          "managerWeight": "heavy",
          "deadline": "2026-08-12 · 18:00",
          "completionTime": "2026-08-12 · 14:40 (3h 20m early)",
          "managerReview": "Clean layout grid and fluid scrolling."
        }
      ],
      "selfReportMarkdown": "# SELF-REVIEW...",
      "peerReports": [
        {
          "reviewerId": "15",
          "reviewerName": "Nguyen Van Phat",
          "submitted": true,
          "submittedAt": "2026-10-02",
          "markdown": "### Peer Review..."
        }
      ],
      "managerReportMarkdown": "",
      "finalRating": null
    }
  ],
  "pendingReviewers": [
    {
      "id": "pend-1",
      "revieweeId": "12",
      "revieweeName": "Doan Tuan Anh",
      "reviewerId": "18",
      "reviewerName": "Le Minh Chuong",
      "type": "Peer Review",
      "skipped": false
    }
  ],
  "memberAssignments": [
    {
      "id": "12",
      "name": "Doan Tuan Anh",
      "isSelf": true,
      "submitted": false,
      "skipped": false,
      "stats": { "completion": "95%", "onTime": "90%" },
      "tasks": [],
      "draftMarkdown": ""
    }
  ]
}
```
`memberAssignments` contains the authenticated caller's assigned Self-Review (`isSelf: true`) and assigned Peer Reviews (`isSelf: false`) for Screen 3. An assignment with `skipped: true` displays its saved draft as read-only.

### 2.5 Send Reminders — `POST /api/projects/{project_id}/performance-cycles/{cycle_id}/reminders`
Request body (`SendCycleReminderPayload`):
```json
{
  "cycleId": "cycle-q3-2026",
  "projectId": 1,
  "scope": "reviewee",
  "targets": [
    { "revieweeId": "12", "reviewerId": "12", "reviewType": "self" },
    { "revieweeId": "12", "reviewerId": "18", "reviewType": "peer" }
  ]
}
```

`scope` must be `all_pending`, `reviewee`, or `reviewer`. Each target's
`reviewType` is `self` or `peer`. `cycleId` and `projectId` are required body
fields; the current repository uses the route IDs for persistence and does not
compare those two body values with the route.

Response:
```json
{ "sentCount": 2, "cycleId": "cycle-q3-2026" }
```
`sentCount` is the number of distinct reviewers with at least one reminder row
written for this request. For example, two pending reviews assigned to the same
reviewer produce two history rows and `sentCount: 1`. When no targets qualify,
the endpoint returns `sentCount: 0`.

#### SQL behavior implemented in the backend

- The backend sets `sent_by` from the authenticated Manager's user ID and drops
  targets whose `reviewer_id` matches that ID, including in a mixed batch with
  other reviewers.
- The repository uses one `INSERT ... SELECT` into `[Performance_Cycle_Reminder]`
  for the request. It uses `OPENJSON` to read the targets, so the database should
  run at compatibility level 130 or higher. The batch deduplicates identical
  targets and counts distinct reviewers from the rows actually inserted.
- The insert checks that the cycle belongs to the route project and is not
  `completed`, the reviewee is included in the cycle, and the reviewer belongs to the
  project. A self-review requires the reviewer to be the reviewee. A peer review
  requires a matching assignment for that cycle and reviewer. Submitted and
  skipped reviews are excluded in both cases.
- The existing endpoint currently records reminder history. `sentCount` does
  not indicate notification delivery until the trigger below is deployed.

#### In-app delivery SQL (implemented in repo)

- `[Notification].CK_Notification_Event` (`src/database/schema.sql:206`) already includes `'performance_review_reminder'`.
- `trg_Performance_Cycle_Reminder_Notification` (`src/database/trigger.sql:450`) already creates one shared `[Notification]` (`task_id = NULL`, `event = 'performance_review_reminder'`) and one unread `[Notification_User]` row per distinct reviewer in each reminder batch.
- Only deploying these updated SQL definitions to the live team database remains pending.

### 2.6 Update Task Weight — `PATCH .../reviewees/{user_id}/weights`
Request body (`UpdateTaskWeightInput`):
```json
{ "taskId": 101, "role": "manager", "weight": "heavy" }
```
Response:
```json
{ "calibratedPoints": 9 }
```
- Members may update `role: "self"` for their own tasks only.
- Managers may update `role: "manager"` for any reviewee.
- The API returns `409 Conflict` when updating self weights for a skipped Self-Review.

### 2.7 Upsert Self/Peer Review — `PUT .../reviews/{kind}` (`kind` = `"self"` or `"peer"`)
Idempotent upsert so saving drafts or updating a submitted review never creates duplicate review records.
The API returns `409 Conflict` when saving a draft or submitting a skipped assignment, and `422 Unprocessable Entity` when `submit: true` is sent with fewer than 50 non-whitespace characters in `markdown` (`submit: false` allows empty or short drafts).
Request body (`UpsertReviewReportInput`):
```json
{
  "targetUserId": "12",
  "kind": "self",
  "markdown": "# SELF-REVIEW PERFORMANCE REPORT\n...",
  "submit": true
}
```
Response:
```json
{ "submitted": true, "updatedAt": "2026-10-05T09:15:00Z" }
```

### 2.8a Save Manager Draft — `PUT .../reviewees/{user_id}/draft`
Request body (`SaveManagerDraftInput`, allows empty or short drafts during `manager_reviewing`):
```json
{
  "markdown": "## Working notes...",
  "rating": 4
}
```
Response:
```json
{ "saved": true, "updatedAt": "2026-10-05T09:15:00Z" }
```

### 2.8b Finalize Member Review — `POST .../reviewees/{user_id}/publish`
Request body (`PublishFinalReviewInput`, `markdown` must have `>= 50` non-whitespace characters):
```json
{
  "rating": 4,
  "markdown": "# FINAL PERFORMANCE EVALUATION\n..."
}
```
Response:
```json
{ "published": true, "rating": 4 }
```
> Note: Finalizing an individual member marks `isCalibrated = true` without auto-completing the cycle.

### 2.8b Finalize & Complete Cycle — `POST .../complete`
Requires `cycle.status === "manager_reviewing"` and every non-excluded reviewee to have `isCalibrated === true` (returns `400` if any reviewee remains uncalibrated, `409` if not in `manager_reviewing`).
Response (`ReviewCycle`):
```json
{ "id": "cycle-1", "status": "completed", "..." : "..." }
```

### 2.9 AI Report Assistant — `POST .../ai/report`
Request body (`AiPerformanceReportInput`):
```json
{
  "targetUserId": "12",
  "kind": "manager",
  "mode": "generate",
  "draftText": ""
}
```
Response:
```json
{ "markdown": "# PERFORMANCE REPORT\n..." }
```
- `mode: "generate"`: asks Gemini to write a structured Markdown report using the reviewee's cycle tasks, task-level `managerReview`, and performance metrics.
- `mode: "polish"`: asks Gemini to refine `draftText` using those same task reviews as evidence while preserving the draft's meaning.
- Both modes require project membership. `kind: "self"` requires the caller's own self-review assignment, `kind: "peer"` requires a peer assignment for `targetUserId`, and `kind: "manager"` requires the project's manager role and a reviewee included in the cycle. Unauthorized requests return `403` before Gemini is called.
- Self and peer requests for skipped assignments return `409 Conflict` before Gemini is called.
- Both modes use the models in `GEMINI_MODELS` in configuration order.
- For `429` or `503`, the backend tries the next configured key with the current model before moving on to another model. A provider `404`, `500`, `502`, or `504` advances directly to the next model. Gemini credentials reported as invalid are skipped for the rest of the request. The first nonempty response is returned.
- `503 Service Unavailable`: Gemini has no configured API key. `502 Bad Gateway`: retry options were exhausted, Gemini returned no usable text, or the request failed with an error outside the retry policy. The UI keeps the current draft and shows the error.

### 2.10 Export Final Report — `GET .../reviewees/{user_id}/export?format=pdf|docx|markdown`

`format` is optional and defaults to `markdown`. The backend returns a file
download with `Content-Disposition: attachment`: `application/pdf` for PDF,
the Office Open XML media type for DOCX, and UTF-8 Markdown for `markdown`.
All three formats are generated by the backend.

---

## 3. Expected Business & UI Logic

1. **Strict Session Role Enforcement** (`useRole()`):
   - **Manager (`isManager === true`)**: can access Screen 1 (Cycles Overview), Screen 2 (Create Cycle Modal), Screen 4 (Tracking & Calibration), and Screen 5 (Final Report for all team members). Redirected away from Screen 3.
   - **Member (`isManager === false`)**: can access Screen 1, Screen 3 (Workspace), and Screen 5 (locked strictly to `currentUserId`). Redirected away from Screen 2 & Screen 4.
2. **Task Scope Weight Scale**:
   - `light = 1 pt`, `normal = 2 pts`, `heavy = 3 pts`.
3. **Cycle-Wide Overdue Rule**:
   - Deadlines belong to the cycle, not individual task-count flags (`low_tasks` / `no_tasks`).
   - Reviewee status precedence: `Published` (`isCalibrated`) → `Ready` (self + all peers submitted) → `Overdue` (`cycle.status === "manager_reviewing" && cycle.hasPending`, applied uniformly to all unfinished reviewees) → `In Progress`.
4. **Incomplete-First Sorting (Option 1)**:
   - **Screen 3**: `Pending` cards appear before `Submitted` cards.
   - **Screen 4**: `Overdue` / `In Progress` (rank `0`) → `Ready` (rank `1`) → `Published` (rank `2`).
   - **Screen 5 (Manager)**: `Draft` (`!isCalibrated`) before `Published` (`isCalibrated`).
5. **Non-bubbling Inline Reminders**:
   - Clicking `Remind` inside a reviewee card stops event propagation (`ev.stopPropagation()`) so the inspected reviewee in Band 2/3 remains unchanged.

---

## 4. Current Implementation

| Layer | File Path | Status |
| :--- | :--- | :--- |
| **Backend Router & Schemas** | `src/backend/app/routers/performance_review_router.py`, `src/backend/app/schemas/performance_review.py` | Implemented and mounted in `app/main.py`; requests use the verified current-user dependency and `PerformanceReviewService` / `PerformanceReviewRepository`. |
| **Backend persistence and generation** | `src/backend/app/services/performance_review/repository.py`, `src/backend/app/services/performance_review/service.py`, `src/backend/app/services/performance_review/scheduler.py`, `src/backend/app/services/performance_review/listener.py` | Cycle data is SQL-backed; deadline transition jobs are synced via SQL Server Service Broker (`service_broker.sql`) and `APScheduler`. AI report actions return Gemini's Markdown or an API error. |
| **Reminder delivery** | `src/database/schema.sql`, `src/database/trigger.sql`, `src/frontend/src/features/notifications/` | Backend history writes, sender filtering, and Inbox display are implemented. The event constraint migration and notification trigger are pending. |
| **Frontend API Client** | `src/frontend/src/services/api/performanceReview.ts` | Calls the project-scoped performance-cycle routes. |
| **Frontend Query Keys & Export** | `src/frontend/src/services/api/queryKeys.ts`, `src/frontend/src/services/api/index.ts` | Registered under the performance-review API and cycle query keys. |
| **Domain Types and UI** | `src/frontend/src/types/performanceReview.ts`, `src/frontend/src/features/performance-review/` | Types and screens are wired to `/performance-review`. |
