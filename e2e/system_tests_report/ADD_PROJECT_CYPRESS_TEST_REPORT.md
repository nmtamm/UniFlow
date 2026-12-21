# Cypress System Test Report: Add Project

## Test run

- **Date:** 2026-12-21
- **Spec:** `e2e/tests/add-project.cy.js`
- **Result:** 8 passing, 0 failing
- **Backend unit tests:** 18 passing (`src/backend/tests/test_unit_add_project.py`)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:add-project`

## PA5 System Test Execution & Coverage Summary (Add Project)

| Metric / Scope | Total / Statement % | Passed / Method % | Failed / Branch % | Notes / Target (>= 80% Statement) |
| :--- | :---: | :---: | :---: | :--- |
| **System Test Execution (Turn 1)** | 8 | 8 | 0 | Cypress E2E (`add-project.cy.js`) \| 0 Defects Found \| Date Tested: 2026-12-21 |
| **BE Coverage - Add Project Scope (`coverage.py` + Python AST)** | 45.71% (410/897) | 25.00% (29/116) | 16.67% (35/210) | BELOW 80% (Turn 1): `project_router`, `discord_router`, `telegram_router`, `projects/service`, `projects/repository`, `schemas/project` (files also contain project-settings & live Discord/Telegram OAuth paths outside Add Project UI) |
| **FE Coverage - Add Project Scope (`vite-plugin-istanbul` + `nyc`)** | 67.14% (427/636) | 70.81% (131/185) | 55.72% (268/481) | BELOW 80% (Turn 1): `AddProjectModal`, `ServerModal`, `DiscordRoleModal`, `TelegramRoleModal`, `RoleReviewModal`, `UsernameSearch`, `DashboardPage`, `api/projects` (69.06% Lines; external OAuth redirects excluded) |

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F07 Add project | 5 | 8 | Yes |

## Scenario-to-feature mapping

| ID | Scenario | Feature(s) exercised | Proof screenshot |
|---|---|---|---|
| TC1 | Add project with Discord Server (Admin user) | F07 Discord server connection, role/username mapping, review confirmation, DB persistence & `Temp_Discord_Server` cleanup | `e2e/cypress/screenshots/add-project.cy.js/tc1-discord-project-created.png` |
| TC2 | Add project with Telegram Group | F07 Telegram group retrieval, role/username mapping, review confirmation, DB persistence | `e2e/cypress/screenshots/add-project.cy.js/tc2-telegram-project-created.png` |
| TC3 | Member does not exist in UniFlow database (left empty) | F07 empty username validation (`All members must have a username.`) & disabled `Review assignments` button | `e2e/cypress/screenshots/add-project.cy.js/tc3-empty-member-username-disabled.png` |
| TC4 | Review member assignments before project creation | F07 `Confirm new project` assignment summary modal (`Project team`, member count, mapped usernames/roles) | `e2e/cypress/screenshots/add-project.cy.js/tc4-review-assignments-modal.png` |
| TC5 | Cancel project setup flow before confirmation | F07 cancel on `Select a server/group` → `Discard & Exit` → `Temp_Discord_Server` cleared & no project created | `e2e/cypress/screenshots/add-project.cy.js/tc5-cancel-discard-modal.png` |
| TC6 | Username is not selected from dropdown list | F07 dropdown-only username enforcement (`Please select a username from the dropdown for every member.`) & disabled `Review assignments` button | `e2e/cypress/screenshots/add-project.cy.js/tc6-manual-username-not-from-dropdown.png` |
| TC7 | Discord Server already existed in UniFlow database | F07 duplicate Discord server detection via live `/check-existence` & disabled `Confirm selection` button | `e2e/cypress/screenshots/add-project.cy.js/tc7-discord-server-already-exists.png` |
| TC8 | Telegram Group already existed in UniFlow database | F07 duplicate Telegram group detection via live `/check-existence`, duplicate alert notification & temp group cleanup | `e2e/cypress/screenshots/add-project.cy.js/tc8-telegram-group-already-exists.png` |

## Functional coverage contribution

This suite tests F07 (Add project) across both Discord and Telegram flows, validation guards, cancellation, and duplicate-server/group checks.
**Functional coverage = 1 tested use case / 23 use-case-model features x 100 = 4.35%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server (`local-mssql`) and the backend (`src/backend/README.md`), then start the frontend:

```bash
cd src/frontend
npm install
npm run dev
```

### 2. Install and run Cypress

```bash
cd e2e
npm install
npx cypress install
npm run cypress:add-project
```

The suite registers isolated test users, seeds temporary Discord/Telegram staging rows in local SQL Server, exercises the live frontend Add Project modals and backend endpoints end-to-end, captures proof screenshots for TC1–TC8 under `e2e/cypress/screenshots/add-project.cy.js/`, and cleans up all test fixtures after the run.
