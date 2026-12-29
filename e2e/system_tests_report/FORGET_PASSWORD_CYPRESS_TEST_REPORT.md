# Cypress System Test Report: Forget Password (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/forget-password.cy.js`
- **Result:** 6 passing, 0 failing (6 total scenarios, verified live in 15s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 15s
- **Command:** `python3 scripts/system_testing_agent.py --component forget-password`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F05 Forget Password | 5 | 6 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC1: password reset for valid registered username | Pass |
| `2` | TC2: password reset for non-existent username | Pass |
| `3` | TC3: enter reset password obeying complexity rules | Pass |
| `4` | TC4: enter reset password failing complexity rules | Pass |
| `5` | TC5: login after reset password successfully | Pass |
| `6` | TC6: reset password is similar to current password | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were found in the Forget Password Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/auth/ForgotPasswordModal.tsx` | 100.00% (35/35) | 87.50% (14/16) | 100.00% (6/6) | 100.00% (35/35) |
| `src/pages/Auth/AuthPage.tsx` | 88.89% (16/18) | 90.00% (9/10) | 75.00% (3/4) | 88.24% (15/17) |
| `src/services/api/auth.ts` | 80.33% (49/61) | 41.94% (13/31) | 100.00% (8/8) | 92.16% (47/51) |
| `src/utils/account.ts` | 91.03% (71/78) | 73.21% (41/56) | 100.00% (16/16) | 93.44% (57/61) |
| **Total (forget-password FE — 4 files)** | **89.06% (171/192)** | **68.14% (77/113)** | **97.06% (33/34)** | **93.90% (154/164)** |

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
| **Total (forget-password BE — 7 files)** | **85.23% (375/440)** | **95.65% (44/46)** | **68.42% (78/114)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component forget-password
```
