# Cypress System Test Report: Add Project (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/add-project.cy.js`
- **Result:** 16 passing, 0 failing (16 total scenarios, verified live in 1m27s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 1m27s
- **Command:** `python3 scripts/system_testing_agent.py --component add-project`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F07 Add Project | 5 | 16 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC1: Add project with Discord Server (Admin user) via UI + verify DB | Pass |
| `2` | TC2: Add project with Telegram Group via UI + verify DB | Pass |
| `3` | TC3: Member does not exist in UniFlow database (left empty) notifies and disables Review assignments | Pass |
| `4` | TC4: Review member assignments before project creation displays assignment summary modal | Pass |
| `5` | TC5: Cancel project setup flow before confirmation clears temp server and creates no project | Pass |
| `6` | TC6: Username typed manually (not selected from dropdown) notifies and disables Review assignments | Pass |
| `7` | TC7: Discord Server already existed in UniFlow database notifies and disables Confirm selection | Pass |
| `8` | TC8: Telegram Group already existed in UniFlow database notifies and clears temp group | Pass |
| `9` | TC9: Managed project settings, invitation acceptance, removal and deletion via API | Pass |
| `10` | TC10: Project endpoints, settings boundaries, live reads & AddProjectModal Telegram/Discord UI | Pass |
| `11` | TC11 (Coverage Batch): AI key router, Discord router, organize ID endpoints & AddProjectModal error branches | Pass |
| `12` | TC12: DiscordRoleModal validation matrix (0 managers, >1 managers, duplicate username, review Back & Discard) | Pass |
| `13` | TC13: TelegramRoleModal validation (multiple managers, duplicate username) and Discard & Exit | Pass |
| `14` | TC14: ServerModal error state, empty server list, and empty bot URL fallback | Pass |
| `15` | TC15: ProjectSwitcher switches between multiple projects and All projects view | Pass |
| `16` | TC16 (BE Method Boost): member-ids, update-server-id migration, auto-schedule AI settings & cleanup | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

No defects were found in the Add Project Cypress system tests.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/projects/AddProjectModal.tsx` | 82.76% (24/29) | 64.29% (9/14) | 100.00% (5/5) | 82.14% (23/28) |
| `src/features/projects/DiscordRoleModal.tsx` | 93.20% (96/103) | 85.98% (92/107) | 94.87% (37/39) | 93.75% (90/96) |
| `src/features/projects/PickProjectState.tsx` | 0.00% (0/3) | 100.00% (0/0) | 0.00% (0/2) | 0.00% (0/3) |
| `src/features/projects/ProjectSwitcher.tsx` | 85.71% (36/42) | 63.64% (14/22) | 84.62% (11/13) | 86.49% (32/37) |
| `src/features/projects/RoleReviewModal.tsx` | 94.34% (50/53) | 80.23% (69/86) | 100.00% (10/10) | 95.83% (46/48) |
| `src/features/projects/ServerModal.tsx` | 85.71% (54/63) | 78.05% (32/41) | 87.50% (14/16) | 86.67% (52/60) |
| `src/features/projects/TelegramRoleModal.tsx` | 91.03% (71/78) | 82.61% (38/46) | 87.50% (28/32) | 91.30% (63/69) |
| `src/features/projects/UsernameSearch.tsx` | 100.00% (33/33) | 96.30% (26/27) | 100.00% (14/14) | 100.00% (32/32) |
| `src/pages/Dashboard/DashboardPage.tsx` | 92.06% (58/63) | 63.89% (23/36) | 84.62% (11/13) | 93.44% (57/61) |
| `src/services/api/projects.ts` | 79.73% (59/74) | 44.44% (4/9) | 100.00% (20/20) | 79.17% (57/72) |
| **Total (add-project FE — 10 files)** | **88.91% (481/541)** | **79.12% (307/388)** | **91.46% (150/164)** | **89.33% (452/506)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/project.py` | 72.73% (8/11) | 50.00% (1/2) | 100.00% (0/0) |
| `app/routers/project_router.py` | 76.40% (136/178) | 95.45% (21/22) | 65.38% (17/26) |
| `app/schemas/project.py` | 99.06% (105/106) | 100.00% (5/5) | 87.50% (7/8) |
| `app/services/projects/ai_policy.py` | 86.67% (13/15) | 100.00% (1/1) | 75.00% (6/8) |
| `app/services/projects/dispatcher.py` | 80.39% (41/51) | 100.00% (3/3) | 72.22% (13/18) |
| `app/services/projects/listener.py` | 100.00% (9/9) | 100.00% (3/3) | 100.00% (0/0) |
| `app/services/projects/repository.py` | 71.21% (366/514) | 79.07% (34/43) | 60.53% (92/152) |
| `app/services/projects/scheduler.py` | 52.35% (89/170) | 76.92% (10/13) | 27.94% (19/68) |
| `app/services/projects/see_manager.py` | 83.33% (55/66) | 75.00% (12/16) | 37.50% (6/16) |
| `app/services/projects/service.py` | 69.72% (76/109) | 72.41% (21/29) | 27.27% (6/22) |
| **Total (add-project BE — 10 files)** | **73.07% (898/1229)** | **81.02% (111/137)** | **52.20% (166/318)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component add-project
```
