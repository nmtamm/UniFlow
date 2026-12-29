# Cypress System Test Report: Review & Rework Management (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/review-rework-management.cy.js`
- **Result:** 16 passing, 0 failing (16 total scenarios, verified live in 45s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 45s
- **Command:** `python3 scripts/system_testing_agent.py --component review-rework-management`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F19 Review & Rework Management | 5 | 16 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | rejected deliverable in review triggers rework | Pass |
| `2` | manager accepts task submission and marks it done | Pass |
| `3` | completion propagates from child task through all parent tasks | Pass |
| `4` | rework review text is required | Pass |
| `5` | acceptance review text is required | Pass |
| `6` | member cannot evaluate or approve a project task | Pass |
| `7` | rework cannot be created when parent already has an open rework child | Pass |
| `8` | manager cannot approve a task while an open rework child exists | Pass |
| `9` | personal task member can review their own in-review work | Pass |
| `10` | NFR Security: member cannot approve through the status API | Pass |
| `11` | NFR Security: cross-account review request is rejected | Pass |
| `12` | NFR Security: unauthenticated status update is rejected | Pass |
| `13` | NFR Reliability: optimistic-lock mismatch preserves the original status | Pass |
| `14` | NFR Usability: review controls support keyboard focus | Pass |
| `15` | NFR Compatibility: review dialog renders at desktop and mobile widths | Pass |
| `16` | NFR Performance: review status API stays below 500 ms | Pass |

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/StatusConfirmModal.tsx` | 100.00% (6/6) | 100.00% (6/6) | 100.00% (2/2) | 100.00% (6/6) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/TaskEvaluation.tsx` | 93.48% (43/46) | 74.75% (74/99) | 87.50% (7/8) | 95.35% (41/43) |
| `src/features/tasks/TaskModal.tsx` | 93.48% (43/46) | 89.93% (125/139) | 85.71% (6/7) | 93.33% (42/45) |
| `src/features/tasks/logic.ts` | 90.91% (90/99) | 87.85% (94/107) | 100.00% (26/26) | 96.34% (79/82) |
| `src/services/api/tasks.ts` | 77.23% (78/101) | 62.96% (51/81) | 88.24% (30/34) | 82.22% (74/90) |
| **Total (review-rework-management FE — 6 files)** | **87.13% (413/474)** | **83.22% (511/614)** | **88.11% (126/143)** | **90.29% (372/412)** |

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
| **Total (review-rework-management BE — 8 files)** | **82.11% (950/1157)** | **96.20% (76/79)** | **68.53% (307/448)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component review-rework-management
```
