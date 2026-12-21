# Cypress System Test Report: Performance Review

## Test run

- **Date:** 2026-12-21
- **Spec:** `e2e/tests/performance-review.cy.js`
- **Result:** 7 passing, 0 failing
- **Backend unit tests:** 13 passing (`src/backend/tests/test_unit_performance_review.py`)
- **Runtime:** Cypress 16.6.0 / Electron 150
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)
- **Command:** `npm run cypress:performance-review`

## PA5 System Test Execution & Coverage Summary (Performance Review)

| Metric / Scope | Total / Statement % | Passed / Method % | Failed / Branch % | Notes / Target (>= 80% Statement) |
| :--- | :---: | :---: | :---: | :--- |
| **System Test Execution (Turn 1)** | 7 | 7 | 0 | Cypress E2E (`performance-review.cy.js`) \| 0 Defects Found \| Date Tested: 2026-12-21 |
| **BE Coverage - Performance Review Scope (`coverage.py` + Python AST)** | 68.31% (763/1117) | 66.67% (66/99) | 39.00% (117/300) | BELOW 80% (Turn 1): `performance_review_router` (85.07%), `repository` (71.43%), `scheduler` (75.86%), `listener` (77.78%), `schemas` (94.15%), `service` (37.55% — AI report & PDF/DOCX binary generators not exercised) |
| **FE Coverage - Performance Review Scope (`vite-plugin-istanbul` + `nyc`)** | 53.80% (659/1225) | 42.45% (177/417) | 42.88% (548/1278) | BELOW 80% (Turn 1): `PerformanceReviewPage`, `CyclesOverview`, `CreateCycleModal`, `ManagerCalibration`, `MemberWorkspace`, `FinalReport`, `ResolveDeadlineModal`, `usePerformanceReview`, `logic`, `api/performanceReview` (57.72% Lines) |

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F22 Generate performance report | 5 | 7 | Yes |

## Scenario-to-feature mapping

| ID | Scenario | Feature(s) exercised | Proof screenshot |
|---|---|---|---|
| TC1 | Manager launches a new Performance Review Cycle via UI modal | F22 cycle creation via UI modal, `INT IDENTITY` persistence in `[Performance_Cycle]` (`peer_reviewing`) | `e2e/cypress/screenshots/performance-review.cy.js/tc1-manager-create-cycle.png` |
| TC2 | Member RBAC & Self-Review Workspace access | F22 RBAC enforcement (hides `Create Review Cycle`, blocks `POST` with `403`, allows member to open self-review workspace) | `e2e/cypress/screenshots/performance-review.cy.js/tc2-member-rbac-and-workspace.png` |
| TC3 | Self-review validation & submission | F22 minimum-length validation (`422` for short text), live UI self-review submission, SQL `[self_submitted] = 1` verification | `e2e/cypress/screenshots/performance-review.cy.js/tc3-member-self-review-submitted.png` |
| TC4 | Manager Tracking & Calibration + stage transition | F22 `Cycle Tracking & Calibration` view, skip pending reviewers, transition to `manager_reviewing` in SQL | `e2e/cypress/screenshots/performance-review.cy.js/tc4-manager-tracking-and-calibration.png` |
| TC5 | Manager publishes calibration reviews & completes cycle | F22 manager rating/markdown publication, cycle finalization (`completed`), `View final report` UI screen | `e2e/cypress/screenshots/performance-review.cy.js/tc5-final-report-completed.png` |
| TC6 | Final report export RBAC | F22 export authorization (Member `403`, Manager `200` Markdown report with `Performance Review Report` header) & UI Export controls | `e2e/cypress/screenshots/performance-review.cy.js/tc6-final-report-export-rbac.png` |
| TC7 | Manager deletes review cycle via UI dialog & cascade delete | F22 UI delete confirmation dialog (`Delete review cycle`), SQL `ON DELETE CASCADE` verification across `[Performance_Cycle]`, `[Performance_Reviewee]`, and `[Performance_Peer_Assignment]` | `e2e/cypress/screenshots/performance-review.cy.js/tc7-manager-delete-cycle-dialog.png` |

## Functional coverage contribution

This suite tests F22 (Generate performance report) end-to-end across cycle creation, RBAC, self-review validation/submission, manager tracking/calibration, completion, export, and cascade deletion.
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
npm run cypress:performance-review
```

The suite registers isolated Manager and Member accounts, launches a real review cycle through the UI, exercises self-review submission, tracking/calibration, finalization, export RBAC, and UI cascade deletion against live SQL Server, captures proof screenshots for TC1–TC7 under `e2e/cypress/screenshots/performance-review.cy.js/`, and cleans up all test fixtures after the run.
