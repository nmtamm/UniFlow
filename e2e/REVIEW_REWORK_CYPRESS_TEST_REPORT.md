# Cypress System Test Report: Review and Rework Management

## Scope

This suite provides automated system/UI coverage for review and rework management:

- Review task submission
- Review personal task submission
- Request rework
- Approve a submitted task
- Propagate completion through parent tasks

The scenarios exercise the React task detail UI against the FastAPI backend and Microsoft SQL Server database.

## Use cases and features tested

| Use case | Feature coverage | Scenarios |
|---|---|---|
| Review task submission | Manager evaluates an official task, requires a review, accepts or requests rework | Rework rejection, manager acceptance, required review text |
| Review personal task submission | Prevent unauthorized evaluation of personal-review behavior | Member cannot evaluate a project task |
| Request rework | Create a rework child, link it to the parent, set parent status to rework-requested | Rejected deliverable triggers rework |
| Completion propagation | Completing the deepest child automatically completes open parent/grandparent tasks | Three-level child/parent/grandparent cascade |
| Open-child protection | Prevent rework or acceptance while a rework child is open | Open-child rework and approval restrictions |

## Feature scenario mapping

| Scenario | Use case exercised | Verified result |
|---|---|---|
| Rejected deliverable in review triggers rework | Review task submission; Request rework | Parent becomes `rework-requested` and a rework child is created |
| Manager accepts task submission | Review task submission | Submitted official task becomes `done` |
| Completion propagates through parent chain | Completion propagation | Deepest child, parent, and grandparent become `done` |
| Rework review text is required | Review task submission | Continue to rework is disabled without review text |
| Acceptance review text is required | Review task submission | Submit review is disabled without review text |
| Member cannot evaluate project task | Review task submission authorization | Member sees no rework or submit-review controls |
| Parent already has an open rework child | Open-child protection | Rework and review controls are unavailable |
| Cannot approve task with open rework child | Open-child protection | Parent cannot be approved while child remains open |

**Review/Rework use-case coverage = (5 use cases tested / 5 identified Review/Rework use cases) x 100 = 100%**

The identified scope above covers official submission review, rework, personal-review separation, open-child protection, and completion propagation. It does not add unrelated task-board or performance-review features.

## Execution result

- **Date:** 2026-12-17
- **Result:** 8 passing, 0 failing
- **Database:** Microsoft SQL Server
- **Runtime:** Cypress 15.21.2 / Electron

## Run

Start the frontend and backend, then run:

```bash
cd e2e
npm run cypress:review-rework
```
