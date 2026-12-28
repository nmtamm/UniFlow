# Cypress System Test Report: Manual Task Assignment

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `manual-task-creation.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/manual-task-assignment.cy.js`
- **Result:** 22 passing, 0 failing (verified live in 1m39s; includes F14 delete guards & NFR probes)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:manual-task-assignment`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F11 / UC 2.9 Manual Task Assignment (+ F14 Delete Pending & NFR) | 5 | 22 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-MT-01` | Create an official task for a selected assignee | Pass |
| `TC-MT-04` | Reject official task with missing title | Pass |
| `TC-MT-05` | Add valid resource link and cancel draft | Pass |
| `TC-MT-06` | Manager manually assigns official task to team member | Pass |
| `TC-MT-07..10` | Member rejects manual/extracted allocation; manager approves or overrides (4 TCs) | Pass |
| `TC-MT-11` | Manager deletes pending-accept task via modal footer & confirm dialog | Pass |
| `TC-MT-12..13` | Attach Google Drive link and upload device file to Backblaze B2 (2 TCs) | Pass |
| `TC-MT-18..22` | F14 delete cancel, RBAC 403, status conflict 409, unknown 404, unauth 401 (5 TCs) | Pass |
| `TC-MT-23..28` | NFR Security, Usability, Compatibility, Performance, Reliability (6 TCs) | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

- Previously exposed `task_router.py` missing `except TaskError` on `delete_pending_task()` (`500` instead of `403`/`409`/`404`) and `BACKBLAZE_R2_ENDPOINT` typo in `.env`. *(Both fixed and verified passing live 22/22 on 2026-12-28.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Manual/Personal Tasks run (FE: **43.99%** Statement / **35.70%** Branch / **36.51%** Method; BE: **39.91%** Statement / **20.22%** Branch / **84.34%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component manual-task-assignment`.

## Functional coverage contribution

Covers **F11 Manual Task Assignment**, **F14 Delete Pending-Accept Task**, and associated NFR checks independently.

## How to run this system test

```bash
cd e2e
npm run cypress:manual-task-assignment
```
