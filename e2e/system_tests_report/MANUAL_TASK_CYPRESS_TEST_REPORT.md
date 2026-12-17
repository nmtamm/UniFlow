# Cypress System Test Report: Manual Task Creation

## Test run

- **Date:** 2026-12-17
- **Spec:** `e2e/tests/manual-task-creation.cy.js`
- **Result:** 17 passing, 0 failing
- **Runtime:** Cypress 15.21.2 / Electron
- **Database:** Microsoft SQL Server
- **Command:** `npm run cypress:manual-task`

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F10 Create personal task | 5 | 5 | Yes |
| F11 Assign task | 5 | 10+ | Yes |
| F14 Delete pending-accept task | 5 | 1 | **No** |

The F11 count includes manual assignment and the manual/extracted allocation rejection and override scenarios.

## Scenario-to-feature mapping

| Scenario | Feature(s) exercised |
|---|---|
| Create official task | F11 assign task, assignee, required title |
| Create personal task as manager/member | F10 personal task, assignee lock, isolation |
| Member personal-only form | F10 role lock |
| Missing title validation | F10/F11 required-title validation |
| Attach/cancel link | F11 resources |
| Manual team assignment | F11 assignment |
| Manual/extracted rejection and approve/override | F11 allocation review |
| Delete pending task | F14 pending-accept deletion |
| Google Drive link | F11 resources |
| Device file upload | F11 resources |
| Personal isolation | F10 privacy/isolation |
| Personal empty title | F10 validation |

## Functional coverage contribution

The suite adds F10, F11, and F14 coverage, but F14 needs four more dedicated deletion scenarios to meet the minimum-five-scenarios rule.
**Functional coverage = 3 tested use cases / 23 use-case-model features x 100 = 13.04%**

## How to run this system test

### 1. Start the application

Start Microsoft SQL Server and the backend as described in [src/backend/README.md](/Users/nguyenthidieu/Documents/GitHub/CS300_Project/src/backend/README.md). Start the frontend:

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
npm run cypress:manual-task
```

The suite uses Cypress fixtures and SQL cleanup to test official tasks, personal tasks, assignments, resources, deletion, and allocation feedback.


