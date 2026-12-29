# Cypress System Test Report: Personal Task Creation (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/personal-task-creation.cy.js`
- **Result:** 7 passing, 0 failing (7 total scenarios, verified live in 34s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 34s
- **Command:** `python3 scripts/system_testing_agent.py --component personal-task-creation`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F12 Personal Task Creation | 5 | 7 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC1: creates a personal task for the manager and keeps the assignee locked | Pass |
| `2` | TC2: opens a personal-only, locked form for a member | Pass |
| `3` | TC3: member creates a personal task and it is isolated from the manager view | Pass |
| `4` | TC4: manager creates a personal task and it is isolated from the member view | Pass |
| `5` | TC5: verify personal task isolation using project task API visibility | Pass |
| `6` | TC6: personal task rejects an empty title | Pass |
| `7` | TC7 (BVA): personal task title boundaries (whitespace & 101 chars rejected; 1 & 100 chars accepted) | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were found in Personal Task Creation.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/NewTaskModal.tsx` | 85.80% (139/162) | 81.38% (153/188) | 90.20% (46/51) | 90.23% (120/133) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/TaskCard.tsx` | 65.71% (23/35) | 78.38% (58/74) | 87.50% (7/8) | 73.08% (19/26) |
| `src/features/tasks/logic.ts` | 90.91% (90/99) | 87.85% (94/107) | 100.00% (26/26) | 96.34% (79/82) |
| `src/services/api/tasks.ts` | 77.23% (78/101) | 62.96% (51/81) | 88.24% (30/34) | 82.22% (74/90) |
| **Total (personal-task-creation FE — 5 files)** | **84.29% (483/573)** | **81.80% (517/632)** | **88.65% (164/185)** | **88.47% (422/477)** |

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
| **Total (personal-task-creation BE — 8 files)** | **82.11% (950/1157)** | **96.20% (76/79)** | **68.53% (307/448)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component personal-task-creation
```
