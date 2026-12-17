# Cypress System Test Report: Extract Task

## Scope

This suite provides automated system/UI coverage for extracting and reviewing task candidates:

- Extract tasks from clear message streams
- Detect ambiguous or missing deadlines
- Return no candidates for non-actionable chat threads
- Manually edit extracted task cards
- Discard extracted task candidates
- Restrict candidate review to managers

The scenarios exercise the React extraction page, live candidate API, and Microsoft SQL Server candidate data.

## Use cases and features tested

| Use case | Feature coverage | Scenarios |
|---|---|---|
| F09 Extract task | Clear chat extraction; ambiguous deadline handling; non-actionable thread handling | 3 extraction scenarios |
| F13 Edit task details | Manager edits extracted task title and description | 1 edit scenario |
| F14 Delete pending-accept task | Not applicable to candidate discard | Covered by the separate Manual Task suite |
| Extracted-candidate discard | Manager cancels then confirms candidate deletion | 1 discard scenario |
| Missing-deadline correction | Manager adds an ambiguous candidate deadline and makes it confirmable | 1 correction scenario |
| Extraction role authorization | Member cannot review candidate cards | 1 role scenario |

**Extract Task use-case coverage = (3 use cases tested / 3 identified Extract Task use cases) x 100 = 100%**

The three identified use cases for this suite are:

- F09 Extract task
- Editing extracted candidate details
- Discarding extracted candidate tasks

## Feature scenario mapping

| Scenario | Feature(s) exercised | Expected result |
|---|---|---|
| Clear message stream | F09 extraction; candidate review | Clear extracted candidate is visible and reviewable |
| Ambiguous deadline | F09 extraction; deadline blocker | Candidate displays no deadline and Confirm is disabled |
| Non-actionable chat thread | F09 extraction | Extraction produces no Cypress candidate task |
| Manual task-card edit | Extracted candidate edit; title/description save | Updated title and description are persisted and displayed |
| Discard candidate | Extracted candidate delete; cancellation confirmation | Cancel leaves candidate unchanged; confirm removes it |
| Add missing deadline | Candidate edit; deadline validation | Saving a deadline enables Confirm |
| Member access restriction | Candidate review authorization | Member cannot review or open extracted candidate cards |

## Boundary and additional scenarios

- Missing deadline is handled as a blocking field.
- Discarding has both cancellation and confirmation behavior.
- Edited titles and descriptions are persisted through the live extracted-task route.
- Member access is excluded from the candidate review surface.
- Non-actionable extraction is tested without relying on Gemini availability.

## Execution result

- **Date:** 2026-12-17
- **Result:** 7 passing, 0 failing
- **Database:** Microsoft SQL Server
- **Runtime:** Cypress 15.21.2 / Electron
- **Backend unit tests:** 6 passing

## Run

Start the frontend and backend, then run:

```bash
cd e2e
npm run cypress:extract-task
```
