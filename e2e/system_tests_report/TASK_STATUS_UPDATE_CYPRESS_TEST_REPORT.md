# Cypress System Test Report: Task Status Update

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `task-board.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/task-status-update.cy.js`
- **Result:** 5 scenarios (`TC-PT-04`..`TC-PT-08`)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:task-status-update`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Task Status Update | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-PT-04` | Forward transitions (`pending-accept -> to-do -> on-going -> in-review`) | Pass (inherited) |
| `TC-PT-05` | Canceling status transition confirmation keeps task in original column | Pass (inherited) |
| `TC-PT-06` | Blocks backward status transition in UI and API | Pass (inherited) |
| `TC-PT-07` | Manager drags `in-review` task to `done` and submits evaluation review | Pass (inherited) |
| `TC-PT-08` | Manager triggers rework on `in-review` task; unauthenticated `/accept` returns `401` | Pending re-run *(fixed in `task_router.py`)* |

## Turn 1 Defects Exposed (Production Code Frozen)

- In Turn 1, `TC-PT-08` exposed missing `Depends(get_current_user_id)` on `accept_task_router` (`200` instead of `401`). *(Fixed during unit test remediation; re-verify live.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Task Board run (`StatusConfirmModal.tsx`: **100.00%** Statement; `TaskEvaluation.tsx`: **94.11%** Statement; `KanbanColumns.tsx`: **88.88%** Statement). Re-measure individually via `python scripts/system_testing_agent.py --component task-status-update`.

## Functional coverage contribution

Covers forward Kanban transitions, cancel confirmation, backward-move guards, review approval, rework trigger, and unauthenticated `/accept` guard independently.

## How to run this system test

```bash
cd e2e
npm run cypress:task-status-update
```
