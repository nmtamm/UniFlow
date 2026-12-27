# Cypress System Test Report: Edit Task Detail and Delete Task

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `task-board.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/edit-task-detail-and-delete-task.cy.js`
- **Result:** 8 scenarios (`TC-ET-01`..`TC-ET-08`)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:edit-task`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Edit Task Detail and Delete Task | 5 | 8 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-ET-01` | Manager updates assigned task sprint, purpose, and resource link | Pass (inherited) |
| `TC-ET-02` | Member sees core sprint and purpose fields locked (`disabled`) | Pass (inherited) |
| `TC-ET-03` | Member adds and removes resource links without altering sprint/purpose | Pass (inherited) |
| `TC-ET-04` | Member sees personal task core fields locked and edits resource link | Pass (inherited) |
| `TC-ET-05` | Manager deletes pending-accept project task via confirmation modal | Pass (inherited) |
| `TC-ET-06` | Member deletes own personal task from task details | Pass (inherited) |
| `TC-ET-07` | Member `PATCH` metadata on assigned project task returns `403` | Pending re-run *(fixed in `task_router.py`)* |
| `TC-ET-08` | Manager `DELETE` `on-going` project task returns `409`/`403` | Pending re-run *(fixed in `task_router.py`)* |

## Turn 1 Defects Exposed (Production Code Frozen)

- In Turn 1, `TC-ET-07` and `TC-ET-08` leaked HTTP `500` because `task_router.py` did not catch `TaskError`. *(Fixed during unit test remediation; re-verify live.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Task Board run (`TaskEditModal.tsx`: **100.00%** Statement; `DeleteTaskConfirmModal.tsx`: **100.00%** Statement; Task Board BE: **65.91%** Statement). Re-measure individually via `python scripts/system_testing_agent.py --component edit-task-detail-and-delete-task`.

## Functional coverage contribution

Covers editing task metadata/resources, RBAC field locks, and pending/personal task deletion independently.

## How to run this system test

```bash
cd e2e
npm run cypress:edit-task
```
