# Cypress System Test Report: Auto Division

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `task-board.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/auto-division.cy.js`
- **Result:** 8 scenarios (`TC-AD-01`..`TC-AD-08`)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:auto-division`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| Auto Division (Sprint & Purpose) | 5 | 8 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-AD-01` | First-time Sprint Auto Division generates & applies sprints (live Gemini) | Fail in Turn 1 (`apply` `422`) |
| `TC-AD-02` | Incremental Sprint Auto Division preserves locked tasks & assigns backlog | Pass (inherited; requires live Gemini) |
| `TC-AD-03` | Manager assigns tasks manually instead of AI division | Pass (inherited) |
| `TC-AD-04` | Empty backlog keeps `Get suggestions` and `Apply` disabled | Pass (inherited) |
| `TC-AD-05` | First-time Purpose Auto Division generates & applies purposes (live Gemini) | Pass (inherited; requires live Gemini) |
| `TC-AD-06` | Incremental Purpose Auto Division preserves existing purpose & assigns backlog | Pass (inherited; requires live Gemini) |
| `TC-AD-07` | Manager tags purpose manually; Member calling AI proposal API gets `403` | Pass (inherited) |
| `TC-AD-08` | Save, update, delete proposed sprint/purpose & apply proposals via API | Pending live run |

## Turn 1 Defects Exposed (Production Code Frozen)

- `TC-AD-01` returned HTTP `422` when applying a live Gemini sprint proposal draft in Turn 1. *(Live AI cases `TC-AD-01/02/05/06` require `GEMINI_API_KEY` and BYO-LLM configuration.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from merged Task Board run (`SprintProposalPanel.tsx` / `PurposeProposalPanel.tsx`: **82.50%** Statement; `organize_router.py`: **75.00%** Statement; `organization/proposals.py`: **51.78%** Statement). Re-measure individually via `python scripts/system_testing_agent.py --component auto-division`.

## Functional coverage contribution

Covers AI-assisted and manual Sprint/Purpose auto-division, proposal lifecycle API (`TC-AD-08`), empty backlog guards, and Member RBAC independently.

## How to run this system test

```bash
cd e2e
npm run cypress:auto-division
```
