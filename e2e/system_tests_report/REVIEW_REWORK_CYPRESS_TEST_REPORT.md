# Cypress System Test Report: Review and Rework Management (Turn 1)

## Test run

- **Date:** 2026-12-22
- **Turn:** Turn 1 (Production code frozen; real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/review-rework-management.cy.js`
- **Result:** 10 passing, 6 failing (16 total scenarios)
- **Runtime:** Docker backend container (`backendcontainer`), Vite dev server, Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server
- **Duration:** 3 minutes, 36 seconds
- **Command:** `npm run cypress:review-rework`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F18 / UC 2.16 Task Status Update | 5 | 5 | Yes |
| F19 / UC 2.17 Review & Rework Management | 5 | 11 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-RR-01` | Rejected deliverable creates rework and parent-child relationship | **Fail** (Rework control unavailable) |
| `TC-RR-02` | Manager accepts submission and marks it done | **Fail** (Submit review unavailable) |
| `TC-RR-03` | Completion cascades through child and parent tasks | **Fail** (Submit review unavailable) |
| `TC-RR-04` | Rework review text is required | **Fail** (Rework control unavailable) |
| `TC-RR-05` | Acceptance review text is required | **Fail** (Submit review unavailable) |
| `TC-RR-06` | Member cannot evaluate or approve project task | Pass |
| `TC-RR-07` | Open rework child blocks rework creation | Pass |
| `TC-RR-08` | Open rework child blocks manager approval | Pass |
| `TC-RR-09` | Personal task member performs self-review | Pass |
| `TC-RR-10` | Member status update is rejected by RBAC | Pass |
| `TC-RR-11` | Cross-account review request is rejected | Pass |
| `TC-RR-12` | Unauthenticated status update is rejected | Pass |
| `TC-RR-13` | Optimistic-lock mismatch preserves original status | Pass |
| `TC-RR-14` | Review controls support keyboard focus | Pass |
| `TC-RR-15` | Review dialog is responsive at desktop/mobile widths | Pass |
| `TC-RR-16` | Review status API remains below 500 ms | **Fail** (observed 1250 ms) |

## Defects Exposed (Production Code Frozen)

1. **`TC-RR-01`, `TC-RR-02`, `TC-RR-03`, `TC-RR-04`, `TC-RR-05`**: SQL-seeded `in-review` project tasks do not expose manager review actions in the task modal. The dialog shows only rework-oriented or completed content instead of the expected `Rework`/`Submit review` controls.
2. **`TC-RR-16`**: The review status API measured 1250 ms, exceeding the Test Plan target of average response latency below 500 ms.

## System Test Code Coverage (PA5 c.3 - Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/TaskEvaluation.tsx` | 63.64% | 57.39% | 69.23% | 65.57% |
| `src/features/tasks/TaskModal.tsx` | 80.95% | 61.62% | 63.64% | 84.75% |
| `src/features/tasks/TaskBoardView.tsx` | 62.96% | 46.27% | 47.14% | 66.23% |
| `src/features/tasks/TaskStatusActions.tsx` | 63.64% | 75.68% | 50.00% | 70.00% |
| `src/features/tasks/NewTaskModal.tsx` | 6.06% | 1.89% | 4.84% | 6.94% |
| `src/features/tasks/DeleteTaskConfirmModal.tsx` | 40.91% | 16.13% | 33.33% | 45.00% |
| `src/services/api/tasks.ts` | 20.79% | 10.64% | 26.47% | 21.11% |
| **Total (Review/Rework FE)** | **32.89% (798/2426)** | **25.19% (665/2640)** | **24.51% (189/771)** | **Not listed** |

Frontend coverage was collected with `VITE_COVERAGE=true` and `vite-plugin-istanbul`.

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/routers/task_router.py` | 28.03% (87/274) | Included | 13.89% (10/72) |
| `app/services/tasks/service.py` | 23.87% (82/269) | Included | 12.00% (18/150) |
| `app/services/tasks/repository.py` | 34.29% (127/319) | Included | 21.32% (29/136) |
| `app/schemas/task.py` | 62.93% (135/178) | Included | 20.37% (11/54) |
| `app/error/task.py` | 100.00% (5/5) | Included | N/A |
| `app/services/tasks/dispatcher.py` | 77.78% (17/21) | Included | 66.67% (4/6) |
| `app/services/tasks/listener.py` | 77.36% (32/41) | Included | 75.00% (9/12) |
| `app/services/tasks/sse_manager.py` | 95.24% (17/17) | Included | 75.00% (3/4) |
| **Total (Review/Rework BE)** | **38.21% (627/1641)** | **86.88% (139/160)** *(100.00% non-stub)* | **14.10% (86/610)** |

> **Coverage target note:** The measured review/rework system coverage is below the PA5 80% statement/branch target in both stacks. These values are system-test coverage, distinct from unit-test coverage.

Backend coverage was collected from a Docker container running `python -m coverage run --branch --source=app -m app.main`.

## How to run this system test

```bash
cd e2e
npm install
npx cypress install
npm run cypress:review-rework
```
