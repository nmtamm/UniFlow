# Cypress System Test Report: Account Management

## Test run

- **Date:** 2026-12-17
- **Spec:** `e2e/tests/account-management.cy.js`
- **Result:** 35 passing, 0 failing
- **Runtime:** Cypress 15.21.2 / Electron
- **Database:** Microsoft SQL Server
- **Command:** `npm run cypress:account`

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F01 Register | 5 | 8 | Yes |
| F02 Log in | 5 | 6 | Yes |
| F03 Forget password | 5 | 6 | Yes |
| F04 Update full name | 5 | 5 | Yes |
| F05 Update password | 5 | 5 | Yes |
| F06 Delete account | 5 | 5 | Yes |

## Scenario-to-feature mapping

| Scenario group | Scenario count | Features exercised |
|---|---:|---|
| Registration | 8 | F01; username, full-name, password, and confirmation validation |
| Login | 6 | F02; valid/invalid credentials and blank/whitespace/case handling |
| Password reset | 6 | F03; username verification, complexity, mismatch, and old-password protection |
| Full-name update | 5 | F04; valid update and empty/unchanged/minimum/maximum boundaries |
| Password update | 5 | F05; correct/wrong current password and new-password validation |
| Account deletion | 5 | F06; confirmation, password verification, project dependency, and cancellation |

## Functional coverage contribution

This spec tests Account Management use cases F01-F06.

**Functional coverage = 6 tested use cases / 23 use-case-model features x 100 = 26.09%**

## How to run this system test

### 1. Start the application

From the repository root, start Microsoft SQL Server and the backend using the project setup in [src/backend/README.md](/Users/nguyenthidieu/Documents/GitHub/CS300_Project/src/backend/README.md). Then start the frontend:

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

The suite creates isolated account fixtures, executes registration/login/profile/password/deletion scenarios, and cleans them from Microsoft SQL Server after the run.

