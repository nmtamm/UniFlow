# Cypress System Test Report: Performance Review

## Test run

- **Date:** 2026-12-21
- **Turn:** Turn 1 (Production code frozen — real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/performance-review.cy.js`
- **Result:** 7 passing, 0 failing (7 total scenarios)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Backend unit tests:** 13 passing (`src/backend/tests/test_unit_performance_review.py`)
- **Command:** `npm run cypress:performance-review`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F22 / UC 2.2 Generate performance report | 5 | 7 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Turn 1 Status |
|---|---|---|
| `TC1` | Manager creates a performance review cycle through the UI modal | Pass |
| `TC2` | Member RBAC, workspace access, and manager-only cycle creation guard | Pass |
| `TC3` | Self-review minimum-length validation and SQL submission persistence | Pass |
| `TC4` | Manager tracking and calibration view with stage transition | Pass |
| `TC5` | Manager publishes calibration reviews and completes the cycle | Pass |
| `TC6` | Final report export authorization for Member (`403`) and Manager (`200`) | Pass |
| `TC7` | UI delete confirmation and cascade deletion of cycle-related SQL records | Pass |

## Turn 1 Defects Exposed (Production Code Frozen)

No defects were found in the Performance Review Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File / Scope | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| Performance review pages, modals, workspace, final report, hooks, logic, and API | 53.80% (659/1225) | 42.88% (548/1278) | 42.45% (177/417) | 57.72% |
| **Total (Performance Review FE)** | **53.80%** | **42.88%** | **42.45%** | **57.72%** |

> **Coverage note:** Performance Review statement coverage is below the 80% target. The browser suite exercises cycle management and UI workflows but not every export, AI-report, or calibration branch.

### Backend System Test Coverage (`coverage.py --branch` + Python AST)

| File / Scope | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `performance_review_router` | 85.07% | — | — |
| `repository` | 71.43% | — | — |
| `scheduler` | 75.86% | — | — |
| `listener` | 77.78% | — | — |
| `schemas` | 94.15% | — | — |
| `service` | 37.55% | — | — |
| **Total (Performance Review BE)** | **68.31% (763/1117)** | **66.67% (66/99)** | **39.00% (117/300)** |

> **Coverage note:** Performance Review statement coverage is below the 80% target. The AI report and binary PDF/DOCX generation paths are not exercised in this Cypress suite.

## Functional coverage contribution

This suite tests F22 (Generate performance report) end-to-end across cycle creation, RBAC, self-review validation/submission, manager tracking/calibration, completion, export, and cascade deletion.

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
npm run cypress:performance-review
```

The suite registers isolated Manager and Member accounts, launches a real review cycle through the UI, exercises self-review submission, tracking/calibration, finalization, export RBAC, and UI cascade deletion against SQL Server, captures proof screenshots for `TC1`–`TC7`, and cleans up all test fixtures after the run.
