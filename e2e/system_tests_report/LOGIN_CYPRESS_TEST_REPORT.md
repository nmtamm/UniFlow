# Cypress System Test Report: Login

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/login.cy.js`
- **Result:** 6 passing, 0 failing (6 total scenarios, verified live in 10s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:login`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F02 Log in | 5 | 6 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Successful login with valid credentials | Pass |
| `TC2` | Login with non-existent account shows `Username or password is incorrect.` | Pass |
| `TC3` | Login with incorrect password shows `Username or password is incorrect.` | Pass |
| `TC4` | Login with blank input fields shows `Username cannot be empty`, then `Password cannot be empty` | Pass |
| `TC5` | Login with leading/trailing whitespace in username | Pass |
| `TC6` | Login with capitalized username | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Login Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/auth/LoginForm.tsx`: **80.00%** Statement / **55.56%** Branch / **84.62%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component login`.

## Functional coverage contribution

Covers **F02 Log in** authentication, normalization, and error-handling flows independently.

## How to run this system test

```bash
cd e2e
npm run cypress:login
```
