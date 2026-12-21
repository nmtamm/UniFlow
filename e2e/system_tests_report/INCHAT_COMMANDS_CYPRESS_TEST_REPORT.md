# Cypress System Test Report: In-Chat Command Execution

## Test run

- **Date:** 2026-12-21
- **Spec:** `e2e/tests/inchat-commands.cy.js`
- **Result:** 6 passing, 0 failing
- **Backend unit tests:** 13 passing (`src/backend/tests/test_unit_inchat_commands.py`) + 3 passing (`src/telegram_server/tests/test_unit_telegram_commands.py`)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:inchat-commands`

> **UI screenshot note:** In-Chat Commands (`/tasks`, `/todo`, `/ongoing`, `/inreview`, `/done`, `/pending`, `/summary`, `/summaries`) are invoked inside external Discord and Telegram client applications and have no dedicated web screen on the UniFlow frontend (`localhost:5173`). Therefore, browser UI screenshots are not applicable; Cypress executes end-to-end against the live backend command APIs and real local SQL Server database.

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F23 In-chat command | 5 | 6 | Yes |

## Scenario-to-feature mapping

| ID | Scenario | Feature(s) exercised |
|---|---|---|
| TC1 | `/tasks` returns all assigned tasks across all 5 statuses | F23 live SQL task retrieval (`GET /api/tasks`) for linked Discord/Telegram member |
| TC2 | Status-filtered commands (`/pending`, `/todo`, `/ongoing`, `/inreview`, `/done`) | F23 per-status filtering accuracy and exclusion of non-matching statuses |
| TC3 | Unlinked outsider invoking `/tasks` | F23 membership verification and non-member guidance message |
| TC4 | Member with zero assigned tasks invoking `/tasks` | F23 empty task-list handling without server error |
| TC5 | `/summaries` returns ordered SQL checkpoints | F23 chronological checkpoint retrieval (`GET /api/summaries`) |
| TC6 | `/summaries` authorization & project existence guards | F23 outsider rejection (`403`) and unknown server rejection (`404`) |

## Functional coverage contribution

This suite tests F23 (In-chat command) across task listing, status filtering, empty-state handling, summary checkpoint retrieval, and membership/project guards.
**Functional coverage = 1 tested use case / 23 use-case-model features x 100 = 4.35%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server (`local-mssql`) and the backend (`src/backend/README.md`).

### 2. Install and run Cypress

```bash
cd e2e
npm install
npx cypress install
npm run cypress:inchat-commands
```

The suite seeds isolated users, Discord/Telegram projects, tasks across all 5 statuses, and ordered summary checkpoints into local SQL Server, exercises the live in-chat backend endpoints via Cypress, and removes all test fixtures after the run.
