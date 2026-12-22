# Cypress System Test Report: Manual and Personal Task Creation (Turn 1)

## Test run

- **Date:** 2026-12-22
- **Turn:** Turn 1 (Production code frozen; real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/manual-task-creation.cy.js`
- **Result:** 24 passing, 4 failing (28 total scenarios)
- **Runtime:** Docker backend container (`backendcontainer`), Vite dev server, Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server
- **Duration:** 5 minutes, 43 seconds
- **Command:** `npm run cypress:manual-task`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F10 / UC 2.10 Personal Task Creation | 5 | 5 | Yes |
| F11 / UC 2.9 Manual Task Assignment | 5 | 10 | Yes |
| F14 Delete pending-accept task | 5 | 6 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-MT-01` | Create an official task for a selected assignee | Pass |
| `TC-MT-02` | Create a manager personal task with assignee locked | Pass |
| `TC-MT-03` | Member personal-only locked form | Pass |
| `TC-MT-04` | Reject official task with missing title | Pass |
| `TC-MT-05` | Add a resource link and cancel draft | Pass |
| `TC-MT-06` | Manager manually assigns an official team task | Pass |
| `TC-MT-07` | Member rejects manual allocation; manager approves | Pass |
| `TC-MT-08` | Member rejects manual allocation; manager overrides | Pass |
| `TC-MT-09` | Member rejects extracted allocation; manager approves | Pass |
| `TC-MT-10` | Member rejects extracted allocation; manager overrides | Pass |
| `TC-MT-11` | Manager deletes a pending-accept task | Pass |
| `TC-MT-12` | Attach a Google Drive resource | Pass |
| `TC-MT-13` | Upload a device file attachment | Pass |
| `TC-MT-14` | Member personal task isolated from manager view | Pass |
| `TC-MT-15` | Manager personal task isolated from member view | Pass |
| `TC-MT-16` | Personal-task API visibility isolation | Pass |
| `TC-MT-17` | Personal task rejects an empty title | Pass |
| `TC-MT-18` | Cancel pending-task deletion | Pass |
| `TC-MT-19` | Member cannot delete a pending project task via API | **Fail** (HTTP 500 instead of 403) |
| `TC-MT-20` | Manager cannot delete a non-pending task | **Fail** (HTTP 500 instead of 409) |
| `TC-MT-21` | Unknown task deletion returns not found | **Fail** (HTTP 500 instead of 404) |
| `TC-MT-22` | Unauthenticated deletion is rejected | Pass |
| `TC-MT-23` | Member cannot create an official project task via API | Pass |
| `TC-MT-24` | Unauthenticated manual task creation is rejected | Pass |
| `TC-MT-25` | Task creation supports keyboard focus navigation | Pass |
| `TC-MT-26` | Desktop/mobile responsive task creation | Pass |
| `TC-MT-27` | Task-list API latency below 500 ms | **Fail** (observed 648 ms) |
| `TC-MT-28` | Cancel/delete database consistency | Pass |

## Defects Exposed (Production Code Frozen)

1. **`TC-MT-19`, `TC-MT-20`, `TC-MT-21` (`task_router.py:731-746`)**: `delete_pending_task()` calls `TaskService.delete_task()` without catching `TaskError`. Authorization/status/not-found violations therefore leak as HTTP 500 instead of the required 403/409/404 responses.
2. **`TC-MT-27`**: The task-list API measured 648 ms in the coverage run, exceeding the Test Plan target of average peak-load latency below 500 ms. This result requires backend/task-list performance investigation.

## System Test Code Coverage (PA5 c.3 - Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/TaskModal.tsx` | 82.54% | 70.71% | 72.73% | 84.75% |
| `src/features/tasks/TaskBoardView.tsx` | 70.37% | 56.22% | 54.29% | 74.03% |
| `src/features/tasks/NewTaskModal.tsx` | 59.09% | 52.08% | 54.84% | 64.16% |
| `src/features/tasks/ResendTaskModal.tsx` | 69.57% | 49.33% | 50.00% | 73.44% |
| `src/features/tasks/DeleteTaskConfirmModal.tsx` | 68.18% | 61.29% | 66.67% | 75.00% |
| `src/features/tasks/TaskStatusActions.tsx` | 68.18% | 72.97% | 66.67% | 75.00% |
| `src/services/api/tasks.ts` | 36.63% | 32.98% | 47.06% | 37.78% |
| **Total (Manual/Personal Tasks FE)** | **43.99% (1095/2489)** | **35.70% (961/2692)** | **36.51% (287/786)** | **Not listed** |

Frontend coverage was collected with `VITE_COVERAGE=true` and `vite-plugin-istanbul`.

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/routers/task_router.py` | 35.84% (107/274) | Included | 23.61% (17/72) |
| `app/services/tasks/service.py` | 36.04% (117/269) | Included | 22.67% (34/150) |
| `app/services/tasks/repository.py` | 54.51% (188/319) | Included | 44.12% (60/136) |
| `app/services/tasks/dispatcher.py` | 77.78% (17/21) | Included | 66.67% (4/6) |
| `app/services/tasks/listener.py` | 77.36% (32/41) | Included | 75.00% (9/12) |
| `app/services/tasks/sse_manager.py` | 95.24% (17/17) | Included | 75.00% (3/4) |
| `app/schemas/task.py` | 71.55% (146/178) | Included | 37.04% (20/54) |
| `app/error/task.py` | 100.00% (5/5) | Included | N/A |
| **Total (Manual/Personal Tasks BE)** | **39.91% (815/2042)** | **84.34% (167/198)** *(99.38% non-stub)* | **20.22% (150/742)** |

> **Coverage target note:** The measured manual/personal task system coverage is below the PA5 80% statement/branch target in both stacks. These values are system-test coverage, distinct from the unit-test suite coverage.

Backend coverage was collected from a Docker container running `python -m coverage run --branch --source=app -m app.main`.

## How to run this system test

```bash
cd e2e
npm install
npx cypress install
npm run cypress:manual-task
```
