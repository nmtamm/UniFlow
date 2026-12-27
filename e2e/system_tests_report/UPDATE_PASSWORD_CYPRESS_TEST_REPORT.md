# Cypress System Test Report: Update Password

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/update-password.cy.js`
- **Result:** 5 scenarios (split from verified 42/42 Turn 2 suite; run individually to refresh)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:update-password`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F05 Update password | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Successful password update shows `Password changed.` | Pass (inherited Turn 2) |
| `TC2` | Wrong current password shows `incorrect` | Pass (inherited Turn 2) |
| `TC3` | New password failing complexity shows `at least 15` | Pass (inherited Turn 2) |
| `TC4` | New password identical to current password shows `different from current` | Pass (inherited Turn 2) |
| `TC5` | Mismatched confirmation password shows `Passwords do not match` | Pass (inherited Turn 2) |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Update Password Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/account/ChangePasswordForm.tsx`: **86.96%** Statement / **81.58%** Branch / **92.86%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component update-password`.

## Functional coverage contribution

Covers **F05 Update password** happy path, current-password verification, complexity, reuse guard, and confirmation mismatch independently.

## How to run this system test

```bash
cd e2e
npm run cypress:update-password
```
