# Cypress System Test Report: In-Chat Command Execution

## Test run

- **Date:** 2026-12-21
- **Turn:** Turn 1 (Production code frozen — real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/inchat-commands.cy.js`
- **Result:** 6 passing, 0 failing (6 total scenarios)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Backend unit tests:** 13 passing (`src/backend/tests/test_unit_inchat_commands.py`) + 3 passing (`src/telegram_server/tests/test_unit_telegram_commands.py`)
- **Command:** `npm run cypress:inchat-commands`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F23 / UC 2.7 In-chat command | 5 | 6 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Turn 1 Status |
|---|---|---|
| `TC1` | `/tasks` returns assigned tasks across all 5 statuses for a linked member | Pass |
| `TC2` | Status-filtered commands (`/pending`, `/todo`, `/ongoing`, `/inreview`, `/done`) | Pass |
| `TC3` | Unlinked outsider invocation is rejected with membership guidance | Pass |
| `TC4` | Member with no assigned tasks receives an empty-task response | Pass |
| `TC5` | `/summaries` returns ordered SQL summary checkpoints | Pass |
| `TC6` | `/summaries` rejects outsiders (`403`) and unknown projects (`404`) | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the In-Chat Command Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| **Total (In-Chat Commands FE)** | **N/A** | **N/A** | **N/A** | **N/A** |

> **Frontend coverage note:** In-Chat Commands execute inside external Discord and Telegram clients and have no dedicated UniFlow web screen. Browser UI coverage is therefore not applicable.

### Backend System Test Coverage (`coverage.py --branch` + Python AST)

| File / Scope | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| In-Chat scope across task and summary routers, services, and repositories | 27.25% (285/1046) | 21.21% (21/99) | 5.47% (22/402) |
| **Total (In-Chat Commands BE)** | **27.25%** | **21.21%** | **5.47%** |

> **Coverage note:** In-Chat statement coverage is below the 80% target. The shared task and summary modules also contain Task Board CRUD, Rework, and Gemini summarization paths outside the in-chat command scope.

## Functional coverage contribution

This suite tests F23 (In-chat command) across task listing, status filtering, empty-state handling, summary checkpoint retrieval, and membership/project guards.

**Functional coverage = 1 tested use case / 23 use-case-model features x 100 = 4.35%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server (`local-mssql`) and the backend (`src/backend/README.md`).

### 2. Run Cypress

```powershell
cd e2e
npm install
npx cypress install
npm run cypress:inchat-commands
```

The suite seeds isolated users, Discord/Telegram projects, tasks across all 5 statuses, and ordered summary checkpoints into SQL Server, exercises the live in-chat backend endpoints through Cypress, and removes all test fixtures after the run.
