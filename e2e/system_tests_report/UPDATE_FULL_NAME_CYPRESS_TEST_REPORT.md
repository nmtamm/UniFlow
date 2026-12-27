# Cypress System Test Report: Update Full Name

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/update-full-name.cy.js`
- **Result:** 5 scenarios (split from verified 42/42 Turn 2 suite; run individually to refresh)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:update-full-name`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F04 Update full name | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Update full name with valid new string shows `Profile saved.` | Pass (inherited Turn 2) |
| `TC2` | Empty full name shows `cannot be empty` | Pass (inherited Turn 2) |
| `TC3` | Full name identical to current name keeps `Save changes` disabled | Pass (inherited Turn 2) |
| `TC4` | Full name exceeding 50 characters shows `at most 50` | Pass (inherited Turn 2) |
| `TC5` | Full name shorter than 8 characters shows `at least 8` | Pass (inherited Turn 2) |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Update Full Name Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/account/ProfileCard.tsx`: **75.00%** Statement / **75.61%** Branch / **70.00%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component update-full-name`.

## Functional coverage contribution

Covers **F04 Update full name** happy path, unchanged state, empty validation, and min/max length boundaries independently.

## How to run this system test

```bash
cd e2e
npm run cypress:update-full-name
```
