# Performance Review REST API Contract

Defines the HTTP API contract, expected business logic, and current frontend/backend placeholders for the **Performance Review** module (`5-screen` workflow: Cycles Overview, Create Cycle Modal, Member Execution Workspace, Manager Tracking & Calibration, and Final Performance Report).

All endpoints are project-scoped under `/api/projects/{project_id}/performance-cycles`, where `project_id` is the positive integer primary key in `[Project]`.

---

## 1. Required Endpoints

| Method | Path | Role | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/projects/{project_id}/performance-cycles` | Manager, Member | List all performance review cycles in the project. |
| `POST` | `/api/projects/{project_id}/performance-cycles` | Manager only | Create and launch a new review cycle with peer assignments and metrics. |
| `PATCH` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/deadline` | Manager only | Extend the cycle deadline and/or skip specific pending reviewers. |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/skip-pending` | Manager only | Skip pending reviewers and advance the cycle to `manager_reviewing`. |
| `GET` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/tracking` | Manager, Member | Return full cycle tracking snapshot (reviewees, tasks, self/peer/manager reports). |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reminders` | Manager only | Dispatch reminder targets for pending self/peer evaluations. |
| `PATCH` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/weights` | Manager, Member | Update task scope weight (`light` / `normal` / `heavy`) for `self` or `manager`. |
| `PUT` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviews/{kind}` | Member | Upsert (`save draft` or `submit`) a `self` or `peer` Markdown review. |
| `POST` | `/api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/publish` | Manager only | Finalize and publish official rating (`1–5`) and manager evaluation report. |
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
    "deadline": "2026-10-07",
    "status": "peer_reviewing",
    "targetCount": 4,
    "memberSubmitted": false,
    "hasPending": true
  }
]
```
Allowed `status` values: `"peer_reviewing" | "manager_reviewing" | "deadline_extended" | "completed"`.

### 2.2 Create Cycle — `POST /api/projects/{project_id}/performance-cycles`
Request body (`CreateCycleInput`):
```json
{
  "name": "Q3 2026 Performance Review",
  "preset": "q3",
  "startDate": "2026-07-01",
  "endDate": "2026-09-30",
  "deadline": "2026-10-07",
  "metrics": ["completion_rate", "on_time_rate", "calibrated_points"],
  "assignments": [
    { "revieweeId": "12", "peerIds": ["15", "18"], "excluded": false }
  ]
}
```
Response: `201 Created` / `200 OK` returning the created `ReviewCycle`.

### 2.3 Resolve Deadline / Skip Pending
- **`PATCH .../deadline`** (`ResolveDeadlineInput`):
  ```json
  { "extendedDeadline": "2026-10-14", "skippedReviewerIds": ["rev-1"] }
  ```
- **`POST .../skip-pending`**:
  ```json
  { "reviewerIds": ["rev-1", "rev-2"] }
  ```
Both return the updated `ReviewCycle`.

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
      "stats": { "completion": "95%", "onTime": "90%" },
      "tasks": [],
      "draftMarkdown": ""
    }
  ]
}
```
Note: `memberAssignments` contains the authenticated caller's assigned Self-Review (`isSelf: true`) and assigned Peer Reviews (`isSelf: false`) for Screen 3.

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
Response:
```json
{ "sentCount": 2, "cycleId": "cycle-q3-2026" }
```
**Integration boundary**: Cycle reminders are intentionally decoupled from the existing task-scoped `[Notification]` table (which currently requires `task_id`). The frontend only dispatches `SendCycleReminderPayload`; the backend decides how cycle reminders are persisted and delivered.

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

### 2.7 Upsert Self/Peer Review — `PUT .../reviews/{kind}` (`kind` = `"self"` or `"peer"`)
Idempotent upsert so saving drafts or updating a submitted review never creates duplicate review records.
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

### 2.8 Finalize & Publish — `POST .../reviewees/{user_id}/publish`
Request body (`PublishFinalReviewInput`):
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
- `mode: "generate"`: synthesizes a structured Markdown report from the reviewee's cycle tasks, `On-Time`/`Late` history, task-level `managerReview`, and points.
- `mode: "polish"`: refines tone and structure of the caller's `draftText`.

### 2.10 Export Final Report — `GET .../reviewees/{user_id}/export?format=pdf|docx|markdown`
- For `docx` and `markdown`, returns a binary/text `Blob` download.
- For `pdf`, the frontend triggers `window.print()` with `@media print` rules (or consumes a server-rendered PDF if provided).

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

## 4. Current Implementation & Placeholder Locations

| Layer | File Path | Status |
| :--- | :--- | :--- |
| **Backend Router & Schemas (Placeholder)** | `CS300_Project/src/backend/app/performance_review_placeholder.py` | **Commented out**; FastAPI router + Pydantic schemas ready to implement and mount in `app/main.py`. |
| **Frontend API Client** | `CS300_Project/src/frontend/src/services/api/performanceReview.ts` | Implemented with live `fetch`/`request` calls to `/api/projects/{projectId}/performance-cycles/...` (no mock data). |
| **Frontend Query Keys & Export** | `CS300_Project/src/frontend/src/services/api/queryKeys.ts`, `src/services/api/index.ts` | Registered under `api.performanceReview` and `queryKeys.performanceCycles` / `performanceTracking`. |
| **Domain Types** | `CS300_Project/src/frontend/src/types/performanceReview.ts` | Complete TypeScript interfaces matching this contract. |
| **Pure Business Logic & Tests** | `CS300_Project/src/frontend/src/features/performance-review/logic.ts`, `logic.test.ts` | Implemented & unit-tested (4/4 passing in Vitest). |
| **UI Screens, Hook & Route** | `CS300_Project/src/frontend/src/features/performance-review/*.tsx`, `src/pages/PerformanceReview/PerformanceReviewPage.tsx`, `src/app/router/routes.tsx`, `src/app/layouts/AppShell.tsx` | Wired at `/performance-review`; displays waiting/error state until backend endpoints are live. |
