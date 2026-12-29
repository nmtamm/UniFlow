# Cypress System Test Report: Update Password (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/update-password.cy.js`
- **Result:** 6 passing, 0 failing (6 total scenarios, verified live in 24s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 24s
- **Command:** `python3 scripts/system_testing_agent.py --component update-password`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F04 Update Password | 5 | 6 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC1: successful password update | Pass |
| `2` | TC2: update password with wrong current password | Pass |
| `3` | TC3: new password fails complexity requirement | Pass |
| `4` | TC4: new password is identical to current password | Pass |
| `5` | TC5: re-entered new password does not match | Pass |
| `6` | TC6 (BVA): password length boundary rejects 14 chars and accepts 15 chars | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were found in the Update Password Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/account/ChangePasswordForm.tsx` | 97.22% (35/36) | 96.15% (25/26) | 100.00% (10/10) | 100.00% (33/33) |
| `src/features/account/useAccount.ts` | 100.00% (26/26) | 100.00% (1/1) | 100.00% (11/11) | 100.00% (25/25) |
| `src/pages/Account/AccountPage.tsx` | 100.00% (1/1) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (1/1) |
| `src/services/api/auth.ts` | 80.33% (49/61) | 41.94% (13/31) | 100.00% (8/8) | 92.16% (47/51) |
| `src/utils/account.ts` | 91.03% (71/78) | 73.21% (41/56) | 100.00% (16/16) | 93.44% (57/61) |
| **Total (update-password FE — 5 files)** | **90.10% (182/202)** | **70.18% (80/114)** | **100.00% (46/46)** | **95.32% (163/171)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/auth.py` | 100.00% (7/7) | 100.00% (1/1) | 100.00% (0/0) |
| `app/routers/auth_router.py` | 88.52% (54/61) | 100.00% (10/10) | 100.00% (6/6) |
| `app/schemas/auth.py` | 100.00% (35/35) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/auth/full_name.py` | 77.78% (21/27) | 100.00% (2/2) | 62.50% (10/16) |
| `app/services/auth/password.py` | 81.25% (13/16) | 100.00% (2/2) | 62.50% (5/8) |
| `app/services/auth/repository.py` | 86.92% (93/107) | 93.33% (14/15) | 60.00% (6/10) |
| `app/services/auth/service.py` | 81.28% (152/187) | 93.75% (15/16) | 68.92% (51/74) |
| **Total (update-password BE — 7 files)** | **85.23% (375/440)** | **95.65% (44/46)** | **68.42% (78/114)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component update-password
```
