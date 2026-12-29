# Cypress System Test Report: Project Settings (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/project-settings.cy.js`
- **Result:** 13 passing, 0 failing (13 total scenarios, verified live in 43s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 43s
- **Command:** `python3 scripts/system_testing_agent.py --component project-settings`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F07b Project Settings | 5 | 13 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | blocks invalid names and message limits and discards all pending edits | Pass |
| `2` | enables interval inputs only for active rules and resets both on discard | Pass |
| `3` | requires the exact project name and cancels deletion without removing the project | Pass |
| `4` | rejects a short key locally and invalid duration values before saving | Pass |
| `5` | rejects an invalid provider key, masks a synthetic key and restores shared limits on removal | Pass |
| `6` | reviews an invitation, retries a conflict and shows the pending member | Pass |
| `7` | shows contextual help and validates automation intervals in minutes | Pass |
| `8` | retains confirmation after a failed deletion and redirects after a successful retry | Pass |
| `9` | keeps membership on cancellation and handles a failed removal before retrying | Pass |
| `10` | switches automation duration units, saves intervals & max messages, and persists after reload | Pass |
| `11` | handles platform-members 500 error in Invite member modal and opens contextual Help popovers | Pass |
| `12` | BE Statement Boost: roles, check-existence, platform-members (Telegram), member/invitation/delete guards | Pass |
| `13` | preserves edits after a failed save and persists only changed fields on retry | Pass |

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/project-settings/AiLimitsResetModal.tsx` | 0.00% (0/9) | 0.00% (0/5) | 0.00% (0/2) | 0.00% (0/9) |
| `src/features/project-settings/ApiKeySection.tsx` | 90.32% (56/62) | 88.52% (54/61) | 77.78% (14/18) | 91.67% (55/60) |
| `src/features/project-settings/DeleteProjectSection.tsx` | 93.94% (31/33) | 75.00% (15/20) | 100.00% (8/8) | 96.88% (31/32) |
| `src/features/project-settings/DurationField.tsx` | 100.00% (25/25) | 95.24% (20/21) | 100.00% (7/7) | 100.00% (25/25) |
| `src/features/project-settings/ProjectSettingsScreen.tsx` | 94.00% (47/50) | 86.49% (32/37) | 94.74% (18/19) | 95.65% (44/46) |
| `src/features/project-settings/RuleCard.tsx` | 100.00% (2/2) | 100.00% (4/4) | 100.00% (2/2) | 100.00% (2/2) |
| `src/features/project-settings/SettingCard.tsx` | 100.00% (2/2) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (2/2) |
| `src/features/project-settings/SettingsHelp.tsx` | 100.00% (5/5) | 100.00% (0/0) | 100.00% (3/3) | 100.00% (5/5) |
| `src/features/project-settings/TeamSection.tsx` | 94.44% (51/54) | 82.00% (41/50) | 90.48% (19/21) | 93.88% (46/49) |
| `src/features/project-settings/TelegramSetupNote.tsx` | 0.00% (0/4) | 0.00% (0/2) | 0.00% (0/3) | 0.00% (0/4) |
| `src/features/project-settings/logic.ts` | 86.44% (102/118) | 79.71% (55/69) | 80.00% (16/20) | 91.49% (86/94) |
| `src/features/project-settings/useAiQuotaWatch.ts` | 44.74% (17/38) | 36.36% (8/22) | 60.00% (3/5) | 45.45% (15/33) |
| `src/features/project-settings/useProjectSettings.ts` | 92.96% (66/71) | 71.43% (10/14) | 94.12% (32/34) | 92.75% (64/69) |
| `src/pages/ProjectSettings/ProjectSettingsPage.tsx` | 83.33% (5/6) | 22.22% (2/9) | 100.00% (1/1) | 83.33% (5/6) |
| `src/services/api/projectSettings.ts` | 90.57% (48/53) | 74.07% (20/27) | 93.75% (15/16) | 90.00% (45/50) |
| **Total (project-settings FE — 15 files)** | **85.90% (457/532)** | **76.54% (261/341)** | **86.88% (139/160)** | **87.45% (425/486)** |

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
| **Total (project-settings BE — 10 files)** | **73.07% (898/1229)** | **81.02% (111/137)** | **52.20% (166/318)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component project-settings
```
