# Cypress System Test Report: Extract Task

## Test run

- **Date:** 2026-12-17
- **Spec:** `e2e/tests/extract-task.cy.js`
- **Result:** 7 passing, 0 failing
- **Backend unit tests:** 6 passing
- **Runtime:** Cypress 15.21.2 / Electron
- **Database:** Microsoft SQL Server
- **Command:** `npm run cypress:extract-task`

## Use cases and scenario count

| Use case | Minimum required scenarios | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F09 Extract task | 5 | 7 | Yes |

The suite also exercises candidate editing/discarding, but these are supporting behaviors rather than a separately listed use case in the use-case model.

## Scenario-to-feature mapping

| Scenario | Feature(s) exercised |
|---|---|
| Clear message stream | F09 candidate extraction |
| Ambiguous deadline | F09 missing-data handling |
| Non-actionable thread | F09 no-candidate result |
| Manual edit | Candidate title/description edit |
| Discard/cancel/confirm | Candidate deletion workflow |
| Add missing deadline | Candidate deadline completion |
| Member access restriction | Candidate review authorization |

## Functional coverage contribution

This suite tests F09 and supporting candidate editing/discard behaviors.
**Functional coverage = 1 tested use case / 23 use-case-model features x 100 = 4.35%**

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
npm run cypress:extract-task
```

The suite inserts temporary extracted candidates, opens and edits them through the live UI, tests discard behavior and missing deadlines, and removes the candidate fixtures after the run.
