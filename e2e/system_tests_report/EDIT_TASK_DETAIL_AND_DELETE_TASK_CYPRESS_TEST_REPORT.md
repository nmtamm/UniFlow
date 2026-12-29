# Cypress System Test Report: Edit Task Detail and Delete Task (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/edit-task-detail-and-delete-task.cy.js`
- **Result:** 9 passing, 0 failing (9 total scenarios, verified live in 25s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 25s
- **Command:** `python3 scripts/system_testing_agent.py --component edit-task-detail-and-delete-task`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F13 Edit Task Detail & F14 Delete Task | 5 | 9 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-ET-01: Manager updates assigned task sprint, purpose, and resource link | Pass |
| `2` | TC-ET-02: Member sees core task sprint and purpose fields locked (disabled) on assigned task | Pass |
| `3` | TC-ET-03: Member adds and removes resource links on assigned task without altering sprint/purpose | Pass |
| `4` | TC-ET-04: Member can edit personal task sprint, purpose, and resource link | Pass |
| `5` | TC-ET-05: Manager deletes a pending-accept project task via confirmation modal | Pass |
| `6` | TC-ET-06: Member deletes their own personal task from task details | Pass |
| `7` | TC-ET-07: Member PATCH metadata on assigned project task returns 403 | Pass |
| `8` | TC-ET-08: Manager DELETE on-going project task returns 409/403 instead of 500 | Pass |
| `9` | TC-ET-09 (BVA): edit task title boundaries (empty & 101 chars rejected; 1 & 100 chars accepted) | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

- In Turn 1, `TC-ET-07` and `TC-ET-08` leaked HTTP `500` because `task_router.py` did not catch `TaskError`. *(Fixed and verified passing live 8/8 on 2026-12-28.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/DeleteTaskConfirmModal.tsx` | 100.00% (5/5) | 100.00% (8/8) | 100.00% (2/2) | 100.00% (5/5) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/TaskEditModal.tsx` | 75.00% (9/12) | 73.85% (48/65) | 70.00% (7/10) | 75.00% (9/12) |
| `src/features/tasks/TaskModal.tsx` | 93.48% (43/46) | 89.93% (125/139) | 85.71% (6/7) | 93.33% (42/45) |
| `src/features/tasks/logic.ts` | 90.91% (90/99) | 87.85% (94/107) | 100.00% (26/26) | 96.34% (79/82) |
| `src/services/api/tasks.ts` | 77.23% (78/101) | 62.96% (51/81) | 88.24% (30/34) | 82.22% (74/90) |
| **Total (edit-task-detail-and-delete-task FE — 6 files)** | **86.10% (378/439)** | **83.68% (487/582)** | **86.90% (126/145)** | **89.21% (339/380)** |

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
| **Total (edit-task-detail-and-delete-task BE — 8 files)** | **82.11% (950/1157)** | **96.20% (76/79)** | **68.53% (307/448)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component edit-task-detail-and-delete-task
```
