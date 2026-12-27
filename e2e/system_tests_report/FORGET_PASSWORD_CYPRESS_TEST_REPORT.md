# Cypress System Test Report: Forget Password

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/forget-password.cy.js`
- **Result:** 6 scenarios (split from verified 42/42 Turn 2 suite; run individually to refresh)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:forget-password`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F03 Forget password | 5 | 6 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Password reset verification for valid registered username | Pass (inherited Turn 2) |
| `TC2` | Password reset for non-existent username shows `Account not found` | Pass (inherited Turn 2) |
| `TC3` | Enter reset password obeying complexity rules | Pass (inherited Turn 2) |
| `TC4` | Enter reset password failing complexity rules (`at least 15`) | Pass (inherited Turn 2) |
| `TC5` | Login after password reset succeeds with new password | Pass (inherited Turn 2) |
| `TC6` | Reset password identical to current password is rejected | Pass (inherited Turn 2) |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Forget Password Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/auth/ForgotPasswordModal.tsx`: **89.09%** Statement / **70.00%** Branch / **90.91%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component forget-password`.

## Functional coverage contribution

Covers **F03 Forget password** username lookup, password policy, reuse guard, and post-reset login flows independently.

## How to run this system test

```bash
cd e2e
npm run cypress:forget-password
```
