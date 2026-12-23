# Cypress System Test Report: Add Project

## Test run

- **Date:** 2026-12-21
- **Turn:** Turn 1 (Production code frozen — real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/add-project.cy.js`
- **Result:** 8 passing, 0 failing (8 total scenarios)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Backend unit tests:** 18 passing (`src/backend/tests/test_unit_add_project.py`)
- **Command:** `npm run cypress:add-project`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F07 / UC 1.4 Add project | 5 | 8 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Turn 1 Status |
|---|---|---|
| `TC1` | Add project with Discord Server, role/username mapping, review confirmation, and SQL persistence | Pass |
| `TC2` | Add project with Telegram Group, role/username mapping, review confirmation, and SQL persistence | Pass |
| `TC3` | Empty-member username validation and disabled `Review assignments` action | Pass |
| `TC4` | Review member assignments and project team summary before creation | Pass |
| `TC5` | Cancel setup flow, discard staged Discord data, and verify no project is created | Pass |
| `TC6` | Reject a manually entered username that is not present in the dropdown | Pass |
| `TC7` | Detect an existing Discord server and disable duplicate confirmation | Pass |
| `TC8` | Detect an existing Telegram group, alert the user, and clean up the temporary group | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Add Project Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File / Scope | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `AddProjectModal`, server, role, review, and username components | 67.14% (427/636) | 55.72% (268/481) | 70.81% (131/185) | 69.06% |
| `DashboardPage` and project API integration | Included in scope | Included in scope | Included in scope | Included in scope |
| **Total (Add Project FE)** | **67.14%** | **55.72%** | **70.81%** | **69.06%** |

> **Coverage note:** Add Project statement coverage is below the 80% target. External OAuth redirects are excluded, and the sampled frontend files also contain flows outside the Add Project UI.

### Backend System Test Coverage (`coverage.py --branch` + Python AST)

| File / Scope | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| Add Project scope across project, Discord, Telegram, schema, service, and repository modules | 45.71% (410/897) | 25.00% (29/116) | 16.67% (35/210) |
| **Total (Add Project BE)** | **45.71%** | **25.00%** | **16.67%** |

> **Coverage note:** Add Project statement coverage is below the 80% target. The project, Discord, and Telegram modules also contain project-settings and live OAuth paths outside this UI workflow.

## Functional coverage contribution

This suite tests F07 (Add project) across Discord and Telegram flows, validation guards, cancellation, and duplicate server/group checks.

**Functional coverage = 1 tested use case / 23 use-case-model features x 100 = 4.35%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server (`local-mssql`) and the backend (`src/backend/README.md`), then start the frontend:

```powershell
cd src/frontend
npm install
npm run dev
```

### 2. Run Cypress

```powershell
cd e2e
npm install
npx cypress install
npm run cypress:add-project
```

The suite registers isolated test users, seeds temporary Discord/Telegram staging rows in SQL Server, exercises the live Add Project modals and backend endpoints end-to-end, captures proof screenshots for `TC1`–`TC8`, and cleans up all test fixtures after the run.
