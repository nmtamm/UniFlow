# Cypress System Test Report: Task Board Features (Turn 1)

## Test run

- **Date:** 2026-12-21
- **Turn:** Turn 1 (Production code frozen — real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/task-board.cy.js`
- **Result:** 24 passing, 5 failing in live Turn 1 run (`TC-ET-07`, `TC-ET-08`, `TC-PT-08` real backend bugs; `TC-AD-01` apply `422` on live Gemini draft; `TC-PT-06` Pydantic `422` updated to `[400, 409, 422]`) — **29 total scenarios**
- **Runtime:** Docker backend container (`backendcontainer`), Vite dev server (`VITE_COVERAGE=true`), Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (isolated temporary `[Project]`, `[Project_Member]`, `[Sprint]`, `[Purpose]`, `[Task]`, `[Resource]`, `[Feedback]`, and `[User]` fixtures cleaned up after run)
- **Command:** `npm run cypress:task-board`

## Use cases and scenario count

| Feature / Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Edit Task Details and Delete Task (`TC-ET-01`..`08`) | 5 | 8 | Yes |
| Add Project Sprints & Purpose (`TC-SP-01`..`06`) | 5 | 6 | Yes |
| Auto Division (`TC-AD-01`..`07`) | 5 | 7 | Yes |
| Progress Tracking & Task Status Update (`TC-PT-01`..`08`) | 5 | 8 | Yes |
| **Total** | **20** | **29** | **Yes** |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Turn 1 Status |
|---|---|---|
| `TC-ET-01` | Manager updates assigned task sprint, purpose, and resource link | Pass |
| `TC-ET-02` | Member sees core sprint and purpose fields locked (`disabled`) on assigned task | Pass |
| `TC-ET-03` | Member adds and removes resource links without altering sprint/purpose | Pass |
| `TC-ET-04` | Member sees personal task core fields locked and edits resource link | Pass |
| `TC-ET-05` | Manager deletes a `pending-accept` project task via confirmation modal | Pass |
| `TC-ET-06` | Member deletes own personal task from card action | Pass |
| `TC-ET-07` | Member `PATCH` metadata on assigned project task returns `403` | **Fail** (Real BE bug: `500`) |
| `TC-ET-08` | Manager `DELETE` `on-going` project task returns `409`/`403` | **Fail** (Real BE bug: `500`) |
| `TC-SP-01` | Manager creates new project sprint via `New sprint` modal | Pass |
| `TC-SP-02` | Manager creates new project purpose via `Organize tasks` modal | Pass |
| `TC-SP-03` | Rejects sprint creation when `end_date < start_date` | Pass |
| `TC-SP-04` | Allows creating duplicate sprint name in same project | Pass |
| `TC-SP-05` | Allows creating duplicate purpose description in same project | Pass |
| `TC-SP-06` | Member cannot access `Organize tasks` or create sprints/purposes (`403`) | Pass |
| `TC-AD-01` | First-time Sprint Auto Division generates & applies new sprints (live Gemini) | **Fail** (`apply` `422`) |
| `TC-AD-02` | Incremental Sprint Auto Division preserves locked tasks & assigns backlog | Pass |
| `TC-AD-03` | Manager assigns tasks manually (`Choose manually` -> `Move to sprint`) | Pass |
| `TC-AD-04` | Empty backlog keeps `Get suggestions` and `Apply` disabled | Pass |
| `TC-AD-05` | First-time Purpose Auto Division generates & applies new purposes (live Gemini) | Pass |
| `TC-AD-06` | Incremental Purpose Auto Division preserves existing purpose & assigns backlog | Pass |
| `TC-AD-07` | Manager tags purpose manually; Member calling AI proposal API gets `403` | Pass |
| `TC-PT-01` | Groups task board by `None`, `Purpose`, and `Sprint` | Pass |
| `TC-PT-02` | Filters task board by `Sprint` and `Status` | Pass |
| `TC-PT-03` | Default assignee filter (`All project members` for Manager; `(you)` for Member) | Pass |
| `TC-PT-04` | Forward status transitions (`pending-accept -> to-do -> on-going -> in-review`) | Pass |
| `TC-PT-05` | Canceling status transition confirmation keeps task in original column | Pass |
| `TC-PT-06` | Blocks backward status transition in UI and API | Pass *(after `422` fix)* |
| `TC-PT-07` | Manager drags `in-review` task to `done` and submits evaluation review | Pass |
| `TC-PT-08` | Manager triggers rework on `in-review` task; unauthenticated `/accept` returns `401` | **Fail** (Real BE bug: `200`) |

## Turn 1 Defects Exposed (Production Code Frozen)

1. **`TC-ET-07` (`task_router.py:601-611`)**: `update_task_metadata` does not catch `TaskError`, leaking HTTP `500` instead of `403` when a non-manager Member sends `PATCH .../tasks/{task_id}`.
2. **`TC-ET-08` (`task_router.py:736-746`)**: `delete_pending_task` does not catch `TaskError`, leaking HTTP `500` instead of `409`/`403` when deleting an `on-going` project task.
3. **`TC-PT-08` (`task_router.py:497-505`)**: `accept_task_router` is missing `Depends(get_current_user_id)`, allowing unauthenticated `POST .../accept` requests to succeed (`200`) instead of returning `401`.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

- **4-feature scoped Task Board files** *(excl. `Extracted*`, `NewTaskModal`, `ResendTaskModal`, `TaskFeedbackSection`)*: **74.97% Statement (`1222/1630`)**, **71.29% Method (`375/526`)**, **69.13% Branch (`1178/1704`)**, **77.63% Lines (`1093/1408`)**.
- **Full Task Board FE scope** *(all `src/features/tasks/*` + `api/tasks.ts` + `api/autoDivision.ts`)*: **67.44% Statement (`1332/1975`)**, **61.97% Method (`396/639`)**, **61.33% Branch (`1302/2123`)**.

Core UI components exercised directly by the 4 features:

| File | Statements | Funcs (Methods) | Branch | Lines |
|---|---:|---:|---:|---:|
| `TaskEditModal.tsx` | 100.00% (14/14) | 100.00% | 62.22% | 100.00% |
| `DeleteTaskConfirmModal.tsx` | 100.00% (8/8) | 100.00% | 89.47% | 100.00% |
| `StatusConfirmModal.tsx` | 100.00% (7/7) | 100.00% | 60.00% | 100.00% |
| `TaskStatusActions.tsx` | 100.00% (8/8) | 100.00% | 96.00% | 100.00% |
| `BoardRequestForm.tsx` | 100.00% (9/9) | 100.00% | 94.73% | 100.00% |
| `organizeBench.tsx` | 94.73% (36/38) | 94.44% | 86.79% | 97.05% |
| `TaskEvaluation.tsx` | 94.11% (48/51) | 88.88% | 68.68% | 95.65% |
| `TaskModal.tsx` | 93.33% (42/45) | 85.71% | 85.71% | 92.85% |
| `logic.ts` | 90.21% (83/92) | 100.00% | 83.49% | 96.10% |
| `TaskCard.tsx` | 89.65% (26/29) | 85.71% | 73.97% | 88.88% |
| `KanbanColumns.tsx` | 88.88% (40/45) | 100.00% | 88.13% | 94.73% |
| `TaskBoardView.tsx` | 82.75% (144/174) | 75.75% | 80.44% | 85.81% |
| `SprintProposalPanel.tsx` / `PurposeProposalPanel.tsx` | 82.50% (66/80) | 66.66% | 82.86% | 82.35% |
| `SprintSetupModals.tsx` | 81.15% (56/69) | 73.68% | 67.74% | 80.00% |

### Backend System Test Coverage (`coverage.py --branch` + Python AST in Docker)

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/schemas/purpose.py` | 100.00% (34/34) | 100.00% (0/0) | 100.00% (0/0) |
| `app/schemas/sprint.py` | 100.00% (46/46) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/tasks/sse_manager.py` | 100.00% (17/17) | 100.00% (4/4) | 75.00% (3/4) |
| `app/schemas/task.py` | 85.39% (152/178) | 88.89% (8/9) | 44.44% (24/54) |
| `app/services/organization/service.py` | 81.25% (104/128) | 44.74% (17/38) | 55.88% (19/34) |
| `app/services/tasks/dispatcher.py` | 80.95% (17/21) | 100.00% (1/1) | 66.67% (4/6) |
| `app/routers/organize_router.py` | 75.00% (123/164) | 80.00% (16/20) | 58.33% (7/12) |
| `app/services/tasks/repository.py` | 67.08% (214/319) | 85.71% (18/21) | 51.47% (70/136) |
| `app/services/tasks/service.py` | 65.06% (175/269) | 51.43% (18/35) | 42.00% (63/150) |
| `app/services/organization/repository.py` | 60.42% (116/192) | 72.22% (13/18) | 56.25% (18/32) |
| `app/services/organization/proposals.py` | 51.78% (102/197) | 75.00% (9/12) | 30.00% (33/110) |
| `app/routers/task_router.py` *(shared w/ Extract & Manual)* | 40.88% (112/274) | 60.00% (12/20) | 22.22% (16/72) |
| **Total (Task Board BE)** | **65.91% (1212/1839)** | **65.17% (116/178)** *(77.33% non-stub)* | **42.13% (257/610)** |

> **Note on Shared Files:** `task_router.py`, `tasks/service.py`, `tasks/repository.py`, `NewTaskModal.tsx`, and `TaskFeedbackSection.tsx` are shared with Manual Task Creation, Personal Task Creation, Extract Task, and Review/Feedback suites (covered in dedicated Cypress specs and Unit Tests, where Task Board Unit Tests achieve **81.89% BE** and **94.43% FE** Statement coverage).

## How to run this system test

### 1. Start the Backend and Frontend

From `src/backend` (official Docker workflow from `src/backend/README.md`):

```powershell
docker build -t backend .
docker run --rm -d --name backendcontainer -p 8000:8000 --network uniflow-network -v "${PWD}:/app" backend
```

From `src/frontend` (set `$env:VITE_COVERAGE="true"` if collecting frontend Istanbul coverage):

```powershell
npm run dev -- --port 5173
```

### 2. Run Cypress

```powershell
cd e2e
npm install
npx cypress install
npm run cypress:task-board
```
