# Cypress System Test Report: Add Project Sprint & Purpose (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/add-project-sprint-and-purpose.cy.js`
- **Result:** 9 passing, 0 failing (9 total scenarios, verified live in 34s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 34s
- **Command:** `python3 scripts/system_testing_agent.py --component add-project-sprint-and-purpose`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F15 Add Project Sprint & Purpose | 5 | 9 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-SP-01: Manager creates a new project sprint via New sprint modal | Pass |
| `2` | TC-SP-02: Manager creates a new project purpose via Organize tasks modal | Pass |
| `3` | TC-SP-03: Rejects sprint creation when end date is before start date | Pass |
| `4` | TC-SP-04: Allows creating duplicate sprint name in the same project | Pass |
| `5` | TC-SP-05: Allows creating duplicate purpose description in the same project | Pass |
| `6` | TC-SP-06: Member cannot access Organize tasks or create sprints/purposes (403) | Pass |
| `7` | TC-SP-07 (BVA): sprint name length (0, 1, 100, 101 chars) & same-day date boundary | Pass |
| `8` | TC-SP-08: sprint-ids, purpose-ids, whitespace/date validation & non-manager 403 guards | Pass |
| `9` | TC-SP-09: NewSprintModal invalid date range guard, description save, bench assign & AI read path | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were found in Add Project Sprint & Purpose.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/SprintSetupModals.tsx` | 77.59% (45/58) | 69.35% (43/62) | 70.59% (12/17) | 77.19% (44/57) |
| `src/features/tasks/TaskBoardView.tsx` | 86.93% (153/176) | 88.46% (161/182) | 83.33% (55/66) | 89.04% (130/146) |
| `src/features/tasks/organizeBench.tsx` | 92.31% (24/26) | 92.59% (50/54) | 94.44% (17/18) | 95.45% (21/22) |
| `src/services/api/autoDivision.ts` | 81.25% (52/64) | 77.36% (41/53) | 100.00% (19/19) | 82.76% (48/58) |
| **Total (add-project-sprint-and-purpose FE — 4 files)** | **84.57% (274/324)** | **84.05% (295/351)** | **85.83% (103/120)** | **85.87% (243/283)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/routers/organize_router.py` | 76.53% (150/196) | 95.24% (20/21) | 33.33% (8/24) |
| `app/schemas/purpose.py` | 100.00% (34/34) | 100.00% (0/0) | 100.00% (0/0) |
| `app/schemas/sprint.py` | 100.00% (46/46) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/organization/proposals.py` | 84.04% (179/213) | 100.00% (13/13) | 74.59% (91/122) |
| `app/services/organization/repository.py` | 72.40% (139/192) | 100.00% (17/17) | 62.50% (20/32) |
| `app/services/organization/service.py` | 81.82% (108/132) | 92.31% (24/26) | 58.82% (20/34) |
| **Total (add-project-sprint-and-purpose BE — 6 files)** | **80.69% (656/813)** | **96.10% (74/77)** | **65.57% (139/212)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component add-project-sprint-and-purpose
```
