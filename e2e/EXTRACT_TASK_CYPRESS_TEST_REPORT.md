# Cypress System Test Report: Extract Task

## Test run

- **Date:** 2026-12-17
- **Spec:** `cypress/e2e/extract-task.cy.js`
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
**Functional coverage = 1 tested use cases / 23 use-case-model features x 100 = 4.35%%**
