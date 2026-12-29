# Cypress System Test Report: Delete Account (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/delete-account.cy.js`
- **Result:** 12 passing, 0 failing (12 total scenarios, verified live in 31s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 31s
- **Command:** `python3 scripts/system_testing_agent.py --component delete-account`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F06 Delete Account | 5 | 12 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC1: delete account successfully | Pass |
| `2` | TC2: delete account rejects wrong username confirmation | Pass |
| `3` | TC3: delete account rejects wrong password | Pass |
| `4` | TC4: delete account fails when user belongs to a project | Pass |
| `5` | TC5: user cancels account deletion progress | Pass |
| `6` | TC6: NFR Security: reject cross-account profile, password, and delete requests | Pass |
| `7` | TC7: NFR Security: reject unauthenticated account mutations | Pass |
| `8` | TC8: NFR Security: store password as a hash rather than plaintext | Pass |
| `9` | TC9: NFR Usability: submit account profile and password forms with the keyboard | Pass |
| `10` | TC10: NFR Usability: reset password confirmation mismatch is reported | Pass |
| `11` | TC11: NFR Compatibility: render account management without overflow at desktop and mobile widths | Pass |
| `12` | TC12: NFR Performance: account profile API stays below 500 ms | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were exposed in the Delete Account Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/account/ChangePasswordForm.tsx` | 97.22% (35/36) | 96.15% (25/26) | 100.00% (10/10) | 100.00% (33/33) |
| `src/features/account/DeleteAccountPanel.tsx` | 91.30% (21/23) | 81.25% (13/16) | 100.00% (8/8) | 100.00% (21/21) |
| `src/features/account/ProfileCard.tsx` | 77.14% (27/35) | 92.00% (23/25) | 60.00% (3/5) | 78.79% (26/33) |
| `src/features/account/useAccount.ts` | 100.00% (26/26) | 100.00% (1/1) | 100.00% (11/11) | 100.00% (25/25) |
| `src/features/auth/AuthBrandPane.tsx` | 33.33% (1/3) | 100.00% (0/0) | 0.00% (0/2) | 33.33% (1/3) |
| `src/features/auth/AuthMascotStage.tsx` | 76.47% (78/102) | 60.87% (28/46) | 85.19% (23/27) | 80.22% (73/91) |
| `src/features/auth/CheckUsernameModal.tsx` | 92.86% (26/28) | 75.00% (6/8) | 100.00% (6/6) | 92.86% (26/28) |
| `src/features/auth/ForgotPasswordModal.tsx` | 100.00% (35/35) | 87.50% (14/16) | 100.00% (6/6) | 100.00% (35/35) |
| `src/features/auth/LoginForm.tsx` | 93.33% (14/15) | 100.00% (4/4) | 87.50% (7/8) | 92.86% (13/14) |
| `src/features/auth/RegisterForm.tsx` | 92.73% (51/55) | 82.86% (29/35) | 95.00% (19/20) | 95.74% (45/47) |
| `src/features/auth/RegistrationHint.tsx` | 100.00% (3/3) | 100.00% (18/18) | 100.00% (1/1) | 100.00% (3/3) |
| `src/features/auth/registrationGuidance.ts` | 91.03% (71/78) | 82.76% (48/58) | 100.00% (8/8) | 92.75% (64/69) |
| `src/features/auth/useSignIn.ts` | 100.00% (9/9) | 100.00% (0/0) | 100.00% (2/2) | 100.00% (9/9) |
| `src/pages/Account/AccountPage.tsx` | 100.00% (1/1) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (1/1) |
| `src/services/api/auth.ts` | 80.33% (49/61) | 41.94% (13/31) | 100.00% (8/8) | 92.16% (47/51) |
| `src/utils/account.ts` | 91.03% (71/78) | 73.21% (41/56) | 100.00% (16/16) | 93.44% (57/61) |
| **Total (delete-account FE — 16 files)** | **88.10% (518/588)** | **77.35% (263/340)** | **92.81% (129/139)** | **91.41% (479/524)** |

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
| **Total (delete-account BE — 7 files)** | **85.23% (375/440)** | **95.65% (44/46)** | **68.42% (78/114)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component delete-account
```
