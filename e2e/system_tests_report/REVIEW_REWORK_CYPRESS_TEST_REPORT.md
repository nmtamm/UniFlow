# Cypress System Test Report: Review and Rework Management

## Test run

- **Date:** 2026-12-17
- **Spec:** `e2e/tests/review-rework-management.cy.js`
- **Result:** 8 passing, 0 failing
- **Runtime:** Cypress 15.21.2 / Electron
- **Database:** Microsoft SQL Server
- **Command:** `npm run cypress:review-rework`

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F18 Update task status | 5 | 8 | Yes |
| F19 Review task submission | 5 | 8 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature(s) exercised |
|---|---|
| Rejected deliverable triggers rework | F19 review, rework child creation |
| Manager accepts submission | F18 status update, F19 approval |
| Child completion propagates | F18 status cascade, F19 completion workflow |
| Rework text required | F19 review validation |
| Acceptance text required | F19 approval validation |
| Member cannot evaluate project task | F19 role authorization |
| Open rework child blocks rework | F18/F19 open-child protection |
| Open rework child blocks approval | F18/F19 open-child protection |

## Functional coverage contribution

This suite tests F18 and F19:
**Functional coverage = 2 tested use cases / 23 use-case-model features x 100 = 8.7%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server and the backend using [src/backend/README.md](/Users/nguyenthidieu/Documents/GitHub/CS300_Project/src/backend/README.md), then start the frontend:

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
npm run cypress:review-rework
```

The suite creates temporary in-review parent/child tasks, executes review and rework actions, verifies SQL status changes, and removes its fixtures after the run.
