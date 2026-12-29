# Cypress System Test Report: Auto Division (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/auto-division.cy.js`
- **Result:** 11 passing, 0 failing (11 total scenarios, verified live in 44s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 44s
- **Command:** `python3 scripts/system_testing_agent.py --component auto-division`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F16 Auto Division | 5 | 11 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-AD-01: First-time Sprint Auto Division generates and applies new sprints via live Gemini | Pass |
| `2` | TC-AD-02: Incremental Sprint Auto Division preserves locked tasks and partitions unassigned tasks | Pass |
| `3` | TC-AD-03: Manager assigns tasks manually instead of AI division | Pass |
| `4` | TC-AD-04: Auto Division with empty backlog keeps Apply disabled and shows no tasks needing suggestion | Pass |
| `5` | TC-AD-05: First-time Purpose Auto Division generates and applies new purposes via live Gemini | Pass |
| `6` | TC-AD-06: Incremental Purpose Auto Division preserves existing purpose and assigns unassigned task | Pass |
| `7` | TC-AD-07: Manager tags purpose manually and Member calling AI proposal API receives 403 | Pass |
| `8` | TC-AD-08: Save, update, delete proposed sprint/purpose & apply sprint/purpose proposals | Pass |
| `9` | TC-AD-09: Proposal GET current, stale revision 409 conflict & member 403 boundaries | Pass |
| `10` | TC-AD-10: Organize tasks modal tab switching & 503 AI suggest error handling | Pass |
| `11` | TC-AD-11: ProposalPanel 405 load error, populated Sprint/Purpose panels & PUT validation branches | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

- `TC-AD-01` returned HTTP `422` when applying a live Gemini sprint proposal draft because SQL Server `DATETIME` columns caused `OrganizationRepository.get_project_sprints()` to emit `YYYY-MM-DDT00:00:00` instead of `YYYY-MM-DD`. *(Fixed by slicing `.isoformat()[:10]` and verified passing live 8/8 on 2026-12-28.)*

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/tasks/PurposeProposalPanel.tsx` | 86.84% (33/38) | 81.82% (27/33) | 83.33% (15/18) | 90.62% (29/32) |
| `src/features/tasks/SprintProposalPanel.tsx` | 86.84% (33/38) | 78.38% (29/37) | 83.33% (15/18) | 90.62% (29/32) |
| `src/features/tasks/organizeBench.tsx` | 92.31% (24/26) | 92.59% (50/54) | 94.44% (17/18) | 95.45% (21/22) |
| `src/services/api/autoDivision.ts` | 81.25% (52/64) | 77.36% (41/53) | 100.00% (19/19) | 82.76% (48/58) |
| **Total (auto-division FE — 4 files)** | **85.54% (142/166)** | **83.05% (147/177)** | **90.41% (66/73)** | **88.19% (127/144)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/routers/organize_router.py` | 76.53% (150/196) | 95.24% (20/21) | 33.33% (8/24) |
| `app/schemas/purpose.py` | 100.00% (34/34) | 100.00% (0/0) | 100.00% (0/0) |
| `app/schemas/sprint.py` | 100.00% (46/46) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/ai/activity.py` | 95.00% (19/20) | 100.00% (2/2) | 50.00% (1/2) |
| `app/services/ai/feature.py` | 100.00% (3/3) | 100.00% (1/1) | 100.00% (0/0) |
| `app/services/ai/gemini.py` | 84.96% (96/113) | 100.00% (6/6) | 50.00% (12/24) |
| `app/services/ai/key_crypto.py` | 80.00% (24/30) | 66.67% (2/3) | 50.00% (1/2) |
| `app/services/ai/key_repository.py` | 64.58% (31/48) | 80.00% (4/5) | 33.33% (4/12) |
| `app/services/ai/key_service.py` | 77.08% (37/48) | 100.00% (8/8) | 41.67% (5/12) |
| `app/services/ai/project_runs.py` | 76.35% (184/241) | 100.00% (17/17) | 50.00% (48/96) |
| `app/services/ai/provider.py` | 77.78% (70/90) | 100.00% (4/4) | 65.62% (21/32) |
| `app/services/ai/run_repository.py` | 86.43% (172/199) | 88.89% (16/18) | 68.33% (41/60) |
| `app/services/organization/proposals.py` | 84.04% (179/213) | 100.00% (13/13) | 74.59% (91/122) |
| `app/services/organization/repository.py` | 72.40% (139/192) | 100.00% (17/17) | 62.50% (20/32) |
| `app/services/organization/service.py` | 81.82% (108/132) | 92.31% (24/26) | 58.82% (20/34) |
| **Total (auto-division BE — 15 files)** | **80.50% (1292/1605)** | **95.04% (134/141)** | **60.18% (272/452)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component auto-division
```
