# Cypress System Test Report: Delete Account

## Test run

- **Date:** 2026-12-28
- **Turn:** Turn 2 (Split from `account-management.cy.js` into standalone use-case spec)
- **Spec:** `e2e/tests/delete-account.cy.js`
- **Result:** 12 passing, 0 failing (5 functional delete + 7 account NFR, verified live in 32s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:delete-account`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F06 Delete account (+ Account NFR) | 5 | 12 (5 functional + 7 NFR) | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC1` | Delete account successfully redirects to `/login` | Pass |
| `TC2` | Wrong username confirmation keeps `Delete permanently` disabled | Pass |
| `TC3` | Wrong password shows `Incorrect password` | Pass |
| `TC4` | Deleting user belonging to a project fails with `you still belong to this project`, project name, and `Ask each project manager to remove you` | Pass |
| `TC5` | Cancel account deletion keeps account intact | Pass |
| `TC6` | NFR Security: reject cross-account profile, password, and delete requests (`403`) | Pass |
| `TC7` | NFR Security: reject unauthenticated account mutations (`401`) | Pass |
| `TC8` | NFR Security: password stored as hash rather than plaintext | Pass |
| `TC9` | NFR Usability: keyboard submission for profile and password forms | Pass |
| `TC10` | NFR Usability: reset password confirmation mismatch reported | Pass |
| `TC11` | NFR Compatibility: responsive desktop/mobile layout without overflow | Pass |
| `TC12` | NFR Performance: account profile API responds under `500 ms` | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were exposed in the Delete Account Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

> Inherited from the merged Account Management Turn 2 run (`src/features/account/DeleteAccountPanel.tsx`: **84.31%** Statement / **67.50%** Branch / **92.86%** Method; Account BE scope: **79.68%** Statement / **58.33%** Branch / **84.51%** Method). Re-measure individually via `python scripts/system_testing_agent.py --component delete-account`.

## Functional coverage contribution

Covers **F06 Delete account** and cross-cutting account security, usability, compatibility, and performance requirements independently.

## How to run this system test

```bash
cd e2e
npm run cypress:delete-account
```
