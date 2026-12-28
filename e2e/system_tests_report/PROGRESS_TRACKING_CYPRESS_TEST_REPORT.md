# Cypress System Test Report: Progress Tracking

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `task-board.cy.js` and expanded from 3 → 5 TCs to meet PA5 c.2 minimum)
- **Spec:** `e2e/tests/progress-tracking.cy.js`
- **Result:** 5 passing, 0 failing (5 total scenarios, verified live in 17s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:progress-tracking`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Progress Tracking | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-PT-01` | Groups task board by `None`, `Purpose`, and `Sprint` | Pass |
| `TC-PT-02` | Filters task board by `Sprint` and `Status` | Pass |
| `TC-PT-03` | Default assignee filter (`All project members` for Manager; `(you)` for Member) | Pass |
| `TC-PT-09` | Manager filters task board by specific member and resets to `All project members` | Pass |
| `TC-PT-10` | Combined Sprint + Status filters with zero matches hide unmatched tasks and restore on clear | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in Progress Tracking.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Task Board run (`KanbanColumns.tsx`: **88.88%** Statement; `TaskBoardView.tsx`: **82.75%** Statement; `logic.ts`: **90.21%** Statement). Re-measure individually via `python scripts/system_testing_agent.py --component progress-tracking`.

## Functional coverage contribution

Covers board grouping (`None`/`Purpose`/`Sprint`), role-based default filters, member filtering/reset (`TC-PT-09`), and combined empty-match filtering/clearing (`TC-PT-10`) independently.

## How to run this system test

```bash
cd e2e
npm run cypress:progress-tracking
```
