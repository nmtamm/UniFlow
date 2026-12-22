# Cypress System Test Report: Account Management (Turn 2)

## Test run

- **Date:** 2026-12-22
- **Turn:** Turn 2
- **Spec:** `e2e/tests/account-management.cy.js`
- **Result:** 42 passing, 0 failing
- **Automated scenarios:** 42 (35 functional, 7 non-functional)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server
- **Duration:** 4 minutes, 13 seconds
- **Command:** `npm run cypress:account`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`
- **Non-functional reference:** `docs/test/Test_Plan.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F01 Register | 5 | 8 | Yes |
| F02 Log in | 5 | 6 | Yes |
| F03 Forget password | 5 | 6 | Yes |
| F04 Update full name | 5 | 5 | Yes |
| F05 Update password | 5 | 5 | Yes |
| F06 Delete account | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-AM-01` to `TC-AM-08` | Registration basic and alternative flows, including empty fields, duplicate username, password complexity, confirmation mismatch, special characters, and full-name boundaries | Pass |
| `TC-AM-09` to `TC-AM-14` | Valid login, nonexistent account, incorrect password, blank fields, username whitespace, and capitalized username | Pass |
| `TC-AM-15` to `TC-AM-20` | Password reset username verification, nonexistent account, valid reset, complexity, successful login after reset, and old-password reuse protection | Pass |
| `TC-AM-21` to `TC-AM-25` | Valid full-name update and empty, unchanged, maximum-length, and minimum-length alternatives | Pass |
| `TC-AM-26` to `TC-AM-30` | Password update success, wrong current password, complexity, reuse, and confirmation mismatch | Pass |
| `TC-AM-31` to `TC-AM-35` | Account deletion success, confirmation and password validation, project dependency, and cancellation | Pass |
| `TC-AM-36` | Cross-account authorization for profile update, password change, and deletion | Pass |
| `TC-AM-37` | Unauthenticated profile update, password change, and deletion return `401` | Pass |
| `TC-AM-38` | Password reset persists a hash rather than plaintext | Pass |
| `TC-AM-39` | Account profile and password forms support keyboard submission | Pass |
| `TC-AM-40` | Reset-password confirmation mismatch is reported correctly | Pass |
| `TC-AM-41` | Account page renders without horizontal overflow at desktop and mobile widths | Pass |
| `TC-AM-42` | Account profile API update remains below the `500 ms` peak-load target | Pass |


## Non-functional test coverage

| Test Plan category | Account-management coverage | Scenario(s) |
|---|---|---|
| Security | Role-based account mutation authorization and unauthenticated request rejection | `TC-AM-36`, `TC-AM-37` |
| Security | Password encryption at rest / plaintext verification | `TC-AM-38` |
| Usability | Keyboard submission and validation feedback | `TC-AM-39`, `TC-AM-40` |
| Compatibility | Desktop and mobile responsive rendering | `TC-AM-41` |
| Performance Efficiency | Account API response latency below `500 ms` | `TC-AM-42` |
| Reliability | Password update/reset and repeated login behavior continue to be exercised by the functional cases | `TC-AM-15` to `TC-AM-30` |

This suite does not claim external browser-network, Wireshark, axe-core, k6, soak, or 24-hour operational coverage. Those activities require the corresponding external tools and dedicated test environments identified in the Test Plan.

## Functional coverage contribution

The account-management use cases in `Use_Case_Specifications.pdf` are represented by six use cases:

- Register
- Log in
- Forget password
- Update full name
- Update password
- Delete account

## System Test Code Coverage (Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/account/ProfileCard.tsx` | 75.00% | 75.61% | 70.00% | 77.55% |
| `src/features/account/ChangePasswordForm.tsx` | 86.96% | 81.58% | 92.86% | 90.24% |
| `src/features/account/DeleteAccountPanel.tsx` | 84.31% | 67.50% | 92.86% | 91.30% |
| `src/features/account/useAccount.ts` | 100.00% | 50.00% | 100.00% | 100.00% |
| `src/features/auth/ForgotPasswordModal.tsx` | 89.09% | 70.00% | 90.91% | 92.45% |
| `src/features/auth/LoginForm.tsx` | 80.00% | 55.56% | 84.62% | 84.38% |
| `src/features/auth/RegisterForm.tsx` | 86.67% | 74.00% | 92.00% | 90.48% |
| `src/services/api/auth.ts` | 76.67% | 52.17% | 88.89% | 88.24% |
| `src/utils/account.ts` | 89.19% | 76.71% | 100.00% | 93.44% |
| **Total (Account Management FE)** | **84.89% (483/569)** | **70.39% (271/385)** | **90.21% (129/143)** | **89.17% (453/508)** |

Frontend coverage was collected with `VITE_COVERAGE=true` and Istanbul instrumentation. The raw Cypress coverage data contains 14 account/auth-related frontend modules.

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/routers/auth_router.py` | 85.25% (52/61) | Included | 100.00% (6/6) |
| `app/services/auth/service.py` | 76.60% (144/188) | Included | 60.81% (45/74) |
| `app/services/auth/repository.py` | 76.64% (82/107) | Included | 40.00% (4/10) |
| `app/services/auth/full_name.py` | 77.78% (21/27) | Included | 62.50% (10/16) |
| `app/services/auth/password.py` | 75.00% (12/16) | Included | 50.00% (4/8) |
| `app/schemas/auth.py` | 100.00% (36/36) | 100.00% (0/0) | N/A (0/0) |
| `app/error/auth.py` | 100.00% (7/7) | Included | N/A (0/0) |
| `app/utils/auth_token.py` | 75.41% (46/61) | Included | 50.00% (7/14) |
| `app/utils/registration_rate_limit.py` | 81.13% (43/53) | Included | 50.00% (8/16) |
| **Total (Account Management BE)** | **79.68% (443/556)** | **84.51% (60/71)** *(100.00% non-stub)* | **58.33% (84/144)** |

> **Coverage target note:** The account-management backend statement coverage is 79.68%, which is just below the PA5 target of 80.00%. The frontend account-management statement coverage is 84.89%, meeting the target.

The backend coverage artifacts were collected from a Docker container running `python -m coverage run --branch --source=app -m app.main`, using the account-management system scenarios.

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server and the backend from `src/backend`, then start the frontend:

```bash
cd src/frontend
npm install
npm run dev
```

Keep the frontend available at `http://localhost:5173`.

### 2. Install and run Cypress

```bash
cd e2e
npm install
npx cypress install
npm run cypress:account
```

The suite creates isolated account fixtures, executes registration/login/profile/password/deletion scenarios, validates account-management non-functional checks, and cleans the fixtures from Microsoft SQL Server after the run.
