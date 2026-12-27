# Cypress System Test Report: Register

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/register.cy.js`
- **Result:** 8 passing, 0 failing (8 total scenarios, verified live in 19s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:register`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F01 Register | 5 | 8 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Successful registration with valid data | Pass |
| `TC2` | Register with empty required field (`aria-invalid="true"`) | Pass |
| `TC3` | Register with duplicate username shows `already taken` | Pass |
| `TC4` | Register with short password rejected (`at least 15`) | Pass |
| `TC5` | Register with non-matching password confirmation | Pass |
| `TC6` | Register with username containing special characters | Pass |
| `TC7` | Registration full name exceeds 50 characters (`at most 50`) | Pass |
| `TC8` | Registration with short full name (`at least 8`) | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Register Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/auth/RegisterForm.tsx`: **86.67%** Statement / **74.00%** Branch / **92.00%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component register`.

## Functional coverage contribution

Covers **F01 Register** basic and validation/boundary flows independently (self-seeded user fixture and full SQL cleanup in `e2e/support/accountHelpers.js`).

## How to run this system test

```bash
cd e2e
npm run cypress:register
```
