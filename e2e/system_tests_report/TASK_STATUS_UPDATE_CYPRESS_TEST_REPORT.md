# Cypress System Test Report: Task Status Update (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/task-status-update.cy.js`
- **Result:** 5 passing, 0 failing (5 total scenarios, verified live in 21s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 21s
- **Command:** `python3 scripts/system_testing_agent.py --component task-status-update`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F18 Task Status Update | 5 | 5 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-PT-04: Transitions task forward from Pending Accept -> To Do -> On Going -> In Review | Pass |
| `2` | TC-PT-05: Canceling status transition confirmation keeps task in original column | Pass |
| `3` | TC-PT-06: Blocks backward status transition in UI and API | Pass |
| `4` | TC-PT-07: Manager drags In Review task to Done and submits evaluation review | Pass |
| `5` | TC-PT-08: Manager triggers rework on In Review task; unauthenticated /accept returns 401 | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

- In Turn 1, `TC-PT-08` exposed missing `Depends(get_current_user_id)` on `accept_task_router` (`200` instead of `401`). *(Fixed during unit test remediation and verified passing live on 2026-12-28.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/KanbanColumns.tsx` | 88.10% (37/42) | 89.29% (50/56) | 100.00% (12/12) | 94.59% (35/37) |
| `src/features/tasks/StatusConfirmModal.tsx` | 100.00% (6/6) | 100.00% (6/6) | 100.00% (2/2) | 100.00% (6/6) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/TaskCard.tsx` | 65.71% (23/35) | 78.38% (58/74) | 87.50% (7/8) | 73.08% (19/26) |
| `src/features/tasks/TaskEvaluation.tsx` | 93.48% (43/46) | 74.75% (74/99) | 87.50% (7/8) | 95.35% (41/43) |
| `src/features/tasks/logic.ts` | 90.91% (90/99) | 87.85% (94/107) | 100.00% (26/26) | 96.34% (79/82) |
| `src/services/api/tasks.ts` | 77.23% (78/101) | 62.96% (51/81) | 88.24% (30/34) | 82.22% (74/90) |
| **Total (task-status-update FE — 7 files)** | **85.15% (430/505)** | **81.65% (494/605)** | **89.10% (139/156)** | **89.30% (384/430)** |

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
| **Total (task-status-update BE — 8 files)** | **82.11% (950/1157)** | **96.20% (76/79)** | **68.53% (307/448)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component task-status-update
```
