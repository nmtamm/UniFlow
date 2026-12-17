# Cypress System Test Report: Account Management

## Scope

This suite provides automated system/UI coverage for the Account Management use-case group:

- Register
- Log in
- Forget password
- Update full name
- Update password
- Delete account

The scenarios run against the live React frontend, FastAPI backend, and Microsoft SQL Server database.

## Use cases and features tested

| Use case | Feature coverage | Scenarios |
|---|---|---|
| F01 Register | Create account with valid data; required fields; duplicate username; password confirmation and complexity; username characters; full-name limits | 8 registration scenarios |
| F02 Log in | Valid credentials; missing account; wrong password; blank fields; username whitespace and case-sensitive login | 6 login scenarios |
| F03 Forget password | Verify registered and missing usernames; valid/invalid complexity; reset-login success; same-as-old password | 6 reset scenarios |
| F04 Update full name | Valid update; empty name; unchanged name; minimum/maximum length | 5 profile scenarios |
| F05 Update password | Successful update; wrong current password; complexity; same password; confirmation mismatch | 5 password scenarios |
| F06 Delete account | Successful deletion; wrong username confirmation; wrong password; project membership block; cancellation | 5 deletion scenarios |

**Account Management use-case coverage = (6 use cases tested / 6 Account Management use cases) x 100 = 100%**

## Feature scenario mapping

| Scenario group | Cypress scenarios | Feature(s) exercised |
|---|---:|---|
| Registration | 8 | F01; username validation; full-name validation; password validation |
| Login | 6 | F02; credentials; blank inputs; whitespace; case-sensitive usernames |
| Password reset | 6 | F03; username verification; reset complexity; reset success; old-password rejection |
| Full-name update | 5 | F04; valid and invalid profile names |
| Password update | 5 | F05; current-password verification; new-password rules |
| Account deletion | 5 | F06; confirmation; password verification; project dependency; cancellation |

The suite contains 35 Cypress tests.

## Additional negative and boundary scenarios

The suite includes suitable boundary coverage beyond the six use cases:

- Leading/trailing whitespace around a username
- Capitalized username case sensitivity
- Duplicate registration
- Full-name length limits
- Password length and mismatch rules
- Reusing the current password
- Deleting an account that still belongs to a project
- Cancelling a destructive action

## Execution result

- **Date:** 2026-12-17
- **Result:** 35 passing, 0 failing
- **Database:** Microsoft SQL Server
- **Runtime:** Cypress 15.21.2 / Electron

## Run

Start the frontend and backend, then run:

```bash
cd e2e
npm run cypress:account
```
