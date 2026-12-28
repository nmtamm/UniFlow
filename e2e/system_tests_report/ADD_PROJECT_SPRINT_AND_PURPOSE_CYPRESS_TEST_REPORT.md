# Cypress System Test Report: Add Project Sprint & Purpose

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `task-board.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/add-project-sprint-and-purpose.cy.js`
- **Result:** 6 passing, 0 failing (6 total scenarios, verified live in 22s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:sprint-purpose`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Add Project Sprint & Purpose | 5 | 6 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-SP-01` | Manager creates new project sprint via `New sprint` modal | Pass |
| `TC-SP-02` | Manager creates new project purpose via `Organize tasks` modal | Pass |
| `TC-SP-03` | Rejects sprint creation when `end_date < start_date` | Pass |
| `TC-SP-04` | Allows creating duplicate sprint name in same project | Pass |
| `TC-SP-05` | Allows creating duplicate purpose description in same project | Pass |
| `TC-SP-06` | Member cannot access `Organize tasks` or create sprints/purposes (`403`) | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in Add Project Sprint & Purpose.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Task Board run (`SprintSetupModals.tsx`: **81.15%** Statement; `organize_router.py`: **75.00%** Statement; `schemas/sprint.py` & `schemas/purpose.py`: **100.00%** Statement). Re-measure individually via `python scripts/system_testing_agent.py --component add-project-sprint-and-purpose`.

## Functional coverage contribution

Covers sprint/purpose creation, date validation, duplicate policy, and Member RBAC independently.

## How to run this system test

```bash
cd e2e
npm run cypress:sprint-purpose
```
