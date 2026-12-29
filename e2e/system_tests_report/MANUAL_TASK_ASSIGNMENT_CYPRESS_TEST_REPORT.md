# Cypress System Test Report: Manual Task Assignment (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/manual-task-assignment.cy.js`
- **Result:** 37 passing, 0 failing (37 total scenarios, verified live in 3m04s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 3m04s
- **Command:** `python3 scripts/system_testing_agent.py --component manual-task-assignment`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F11 Manual Task Assignment & F14 Delete Pending | 5 | 37 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | creates an official task for a selected assignee | Pass |
| `2` | rejects an official task with a missing title | Pass |
| `3` | adds a valid link and cancels without creating the draft | Pass |
| `4` | validates pending, malformed and duplicate links before submission | Pass |
| `5` | stages multiple files, removes one and keeps the other when switching to links | Pass |
| `6` | manager manually assigns an official task to the team member | Pass |
| `7` | member rejects manual allocation and manager approves it | Pass |
| `8` | member rejects manual allocation and manager overrides it | Pass |
| `9` | member rejects extracted allocation and manager approves it | Pass |
| `10` | member rejects extracted allocation and manager overrides it | Pass |
| `11` | manager deletes a pending-accept task | Pass |
| `12` | attaches an embedded Google Drive document link to Task A | Pass |
| `13` | uploads a file selected from the device for Task A | Pass |
| `14` | F14: cancelling pending-task deletion leaves the task unchanged | Pass |
| `15` | F14: member cannot delete a pending project task through the API | Pass |
| `16` | F14: manager cannot delete a task outside pending-accept status | Pass |
| `17` | F14: deleting an unknown task returns not found | Pass |
| `18` | F14: unauthenticated deletion is rejected | Pass |
| `19` | NFR Security: member cannot create an official project task through the API | Pass |
| `20` | NFR Security: unauthenticated manual task creation is rejected | Pass |
| `21` | NFR Usability: task creation dialog supports keyboard navigation | Pass |
| `22` | NFR Compatibility: task creation renders at desktop and mobile widths | Pass |
| `23` | NFR Performance: task list API stays below 500 ms | Pass |
| `24` | NFR Reliability: cancelled and deleted task operations preserve database consistency | Pass |
| `25` | NewTaskModal multi-link/toggle interactions and Task Router error boundaries | Pass |
| `26` | BVA: task title length boundaries (0/whitespace & 101 chars rejected; 1 & 100 chars accepted) | Pass |
| `27` | Branch Coverage: Task schema validation branches & NewTaskModal 500 error handling | Pass |
| `28` | FE UI Coverage: NewTaskModal link validation, add/remove link, file tab toggle & personal switch | Pass |
| `29` | FE Method Boost: ResendTaskModal UI (cancel, past-date validation, edit & resend with note) & TaskBoardView search/filter | Pass |
| `30` | Coverage Batch: NewTaskModal file stage/remove, Sprint/Purpose/past-date, RejectForm flow & mobile TaskBoard filters | Pass |
| `31` | FeedbackReplyForm & history: expands history, handles 500 error on Reply, sends & edits reply | Pass |
| `32` | NewTaskModal inline Sprint & Purpose creation modals | Pass |
| `33` | TaskBoardView filter controls: member, status, sprint & group-by segmented control | Pass |
| `34` | BE Statement Boost: personal task guards & task resource CRUD/multipart/error branches | Pass |
| `35` | BE Statement Boost 2: task URL auth mismatch, accept/status/delete transition guards | Pass |
| `36` | BE+FE Statement Boost 3: in-chat GET /tasks, update/delete guards & full UI status lifecycle | Pass |
| `37` | BE Coverage Boost: feedback router full CRUD/reply lifecycle & task GET guards | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

- Previously exposed `task_router.py` missing `except TaskError` on `delete_pending_task()` (`500` instead of `403`/`409`/`404`) and `BACKBLAZE_R2_ENDPOINT` typo in `.env`. *(Both fixed and verified passing live 22/22 on 2026-12-28.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/DeleteTaskConfirmModal.tsx` | 100.00% (5/5) | 100.00% (8/8) | 100.00% (2/2) | 100.00% (5/5) |
| `src/features/tasks/NewTaskModal.tsx` | 85.80% (139/162) | 81.38% (153/188) | 90.20% (46/51) | 90.23% (120/133) |
| `src/features/tasks/ResendTaskModal.tsx` | 79.59% (39/49) | 62.30% (38/61) | 58.82% (10/17) | 82.61% (38/46) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/TaskCard.tsx` | 65.71% (23/35) | 78.38% (58/74) | 87.50% (7/8) | 73.08% (19/26) |
| `src/features/tasks/TaskFeedbackSection.tsx` | 92.22% (83/90) | 79.03% (98/124) | 87.88% (29/33) | 96.34% (79/82) |
| `src/features/tasks/TaskModal.tsx` | 93.48% (43/46) | 89.93% (125/139) | 85.71% (6/7) | 93.33% (42/45) |
| `src/features/tasks/logic.ts` | 90.91% (90/99) | 87.85% (94/107) | 100.00% (26/26) | 96.34% (79/82) |
| `src/services/api/tasks.ts` | 77.23% (78/101) | 62.96% (51/81) | 88.24% (30/34) | 82.22% (74/90) |
| **Total (manual-task-assignment FE — 9 files)** | **85.58% (653/763)** | **81.54% (786/964)** | **86.48% (211/244)** | **89.47% (586/655)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/task.py` | 100.00% (5/5) | 100.00% (1/1) | 100.00% (0/0) |
| `app/routers/task_router.py` | 75.00% (228/304) | 95.00% (19/20) | 70.73% (58/82) |
| `app/schemas/task.py` | 95.53% (171/179) | 100.00% (9/9) | 83.33% (45/54) |
| `app/services/tasks/dispatcher.py` | 90.48% (19/21) | 100.00% (1/1) | 83.33% (5/6) |
| `app/services/tasks/listener.py` | 100.00% (4/4) | 100.00% (1/1) | 100.00% (0/0) |
| `app/services/tasks/repository.py` | 79.61% (285/358) | 95.24% (20/21) | 63.82% (97/152) |
| `app/services/tasks/service.py` | 82.16% (221/269) | 95.45% (21/22) | 66.00% (99/150) |
| `app/services/tasks/sse_manager.py` | 100.00% (17/17) | 100.00% (4/4) | 75.00% (3/4) |
| **Total (manual-task-assignment BE — 8 files)** | **82.11% (950/1157)** | **96.20% (76/79)** | **68.53% (307/448)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component manual-task-assignment
```
