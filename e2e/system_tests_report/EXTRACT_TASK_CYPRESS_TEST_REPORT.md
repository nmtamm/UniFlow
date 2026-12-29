# Cypress System Test Report: Extract Task (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/extract-task.cy.js`
- **Result:** 26 passing, 0 failing, 2 pending (manual live-Telegram suites skipped while `telegramservercontainer` is stopped)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 1m42s
- **Command:** `python3 scripts/system_testing_agent.py --component extract-task`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| UC 2.8 Task Extraction | 5 | 28 | Yes (26/26 executed pass; 2 manual live-Telegram pending) |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-ET-01: extract a clear synthetic chat assignment and display its candidate | Pass |
| `2` | TC-ET-02: extract an actionable message with an ambiguous deadline | Pass |
| `3` | TC-ET-03: member requests a change and manager edits and resends the promoted task | Pass |
| `4` | TC-ET-04: manager rejects member feedback and releases the promoted task to To Do | Pass |
| `5` | TC-ET-05: non-actionable synthetic chat produces a no-tasks notice | Pass |
| `6` | TC-ET-06: manager edits a staged candidate and saves the change | Pass |
| `7` | TC-ET-07: manager discards a candidate and its resource | Pass |
| `8` | TC-ET-08: promotion produces a pending assignment that the member accepts | Pass |
| `9` | TC-ET-09: a staged candidate without a deadline cannot be confirmed | Pass |
| `10` | TC-ET-10: a staged candidate without an assignee cannot be confirmed | Pass |
| `11` | TC-ET-18: manager corrects a missing deadline in the candidate editor | Pass |
| `12` | TC-ET-11: cancelling discard preserves the candidate and resource | Pass |
| `13` | TC-ET-12: member cannot see candidate review controls | Pass |
| `14` | TC-ET-13: member token cannot promote a candidate | Pass |
| `15` | TC-ET-14: back-to-back extraction requests are blocked during cooldown | Pass |
| `16` | TC-ET-15: extraction request failure shows a retry message | Pass |
| `17` | TC-ET-16: mobile candidate review keeps the action visible | Pass |
| `18` | TC-ET-17: adversarial synthetic chat is treated as data, not an instruction | Pass |
| `19` | TC-ET-19: extracts real Discord tasks (clear deadline, ambiguous deadline, unassigned) while filtering non-actionable chat, prompt injection, and private secrets | Pass |
| `20` | TC-ET-20: live Discord extraction cursor prevents duplicate extraction when no new messages exist | Pass |
| `21` | TC-ET-22: ExtractedTaskModal edits candidate details, guards blockers, validates link & stages/removes file | Pass |
| `22` | TC-ET-23: ExtractedTaskModal handles confirm 500 error toast and retries promote successfully | Pass |
| `23` | TC-ET-24: ExtractedTaskModal handles discard cancel, 500 error toast, and confirms discard | Pass |
| `24` | TC-ET-25: Extraction trigger button handles 500 error toast and completed no-messages toast | Pass |
| `25` | TC-ET-26: Extracted task multipart edit, malformed JSON 422, missing task 422 & mismatched user 403 | Pass |
| `26` | TC-ET-27: Mounted legacy extraction toolbar (TaskDivisionModal) and extraction error branches | Pass |
| `27` | TC-ET-21: extracts new candidates from real Telegram assignments | Pending (Manual Telegram) |
| `28` | TC-ET-22: receives a new message from a Telegram group | Pending (Manual Telegram) |

## Turn 2 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

1. **`TC-ET-13`:** The member promotion request returned HTTP `500` instead of HTTP `401` or `403`. The promotion route exposed an authorization/TaskError path as an internal server error. The subsequent candidate-preservation assertion was not reached.
2. **`TC-ET-05`:** Live no-actionable-chat extraction completed, but the frontend did not display the no-actionable-tasks notice within 15 seconds.

## Planned manual and non-automated scenarios

| Scenario | Intended coverage | Status |
|---|---|---|
| `TC-ET-NF-01` | BYO-LLM outbound packet/key-storage security audit | Not run |
| `TC-ET-NF-02` | Full RBAC JWT audit across extraction manager-only endpoints | Not run |
| `TC-ET-NF-03` | Authorized SAST and DAST scans | Not run |
| `TC-ET-NF-04` | Prompt-injection schema and secret-protection audit | Not run |
| `TC-ET-NF-05` | AI/provider failover and rate-limit recovery | Not run |
| `TC-ET-NF-06` | Discord/Telegram crawler disconnection recovery | Not run |
| `TC-ET-NF-07` | 50-100 concurrent-user load benchmark below 500 ms | Not run |
| `TC-ET-NF-08` | Summarization spike and 24-hour worker soak | Not run |
| `TC-ET-NF-09` | WCAG 2.2 AA and keyboard/contrast audit | Not run |
| `TC-ET-NF-10` | Think-aloud and SUS >=75 evaluation | Not run |
| `TC-ET-NF-11` | Browser/OS pairwise compatibility | Not run |
| `TC-ET-NF-12` | Discord/Telegram gateway interoperability | Not run |
| `TC-ET-NF-13` | Isolated backend >=80% branch-coverage CI gate | Not run |

These scenarios require live test-provider authorization, external messaging infrastructure, security/load/accessibility tooling, or human participants and were not executable by this Cypress run.

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/extraction/CandidateConfirmModal.tsx` | 100.00% (4/4) | 90.24% (37/41) | 100.00% (2/2) | 100.00% (4/4) |
| `src/features/extraction/DateBadge.tsx` | 80.00% (4/5) | 33.33% (1/3) | 100.00% (1/1) | 100.00% (4/4) |
| `src/features/extraction/ExtractedTaskList.tsx` | 92.59% (25/27) | 87.76% (43/49) | 77.78% (7/9) | 100.00% (23/23) |
| `src/features/extraction/ExtractedTaskModal.tsx` | 95.92% (47/49) | 72.41% (21/29) | 100.00% (14/14) | 95.74% (45/47) |
| `src/features/extraction/ExtractionActions.tsx` | 100.00% (5/5) | 69.23% (9/13) | 100.00% (3/3) | 100.00% (5/5) |
| `src/features/extraction/TaskDivisionModal.tsx` | 88.24% (15/17) | 40.00% (4/10) | 85.71% (6/7) | 88.24% (15/17) |
| `src/features/extraction/logic.ts` | 38.81% (26/67) | 20.00% (8/40) | 43.75% (7/16) | 42.86% (21/49) |
| `src/features/extraction/useExtraction.ts` | 84.09% (74/88) | 67.27% (37/55) | 86.36% (19/22) | 87.06% (74/85) |
| `src/features/extraction/useExtractionCommands.ts` | 100.00% (7/7) | 100.00% (0/0) | 100.00% (4/4) | 100.00% (7/7) |
| `src/pages/Extraction/ExtractionPage.tsx` | 100.00% (1/1) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (1/1) |
| `src/services/api/extraction.ts` | 81.97% (50/61) | 65.22% (30/46) | 91.67% (11/12) | 86.00% (43/50) |
| **Total (extract-task FE — 11 files)** | **77.95% (258/331)** | **66.43% (190/286)** | **82.42% (75/91)** | **82.88% (242/292)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/extraction.py` | 100.00% (7/7) | 100.00% (1/1) | 100.00% (0/0) |
| `app/routers/project_ai_run_routes.py` | 86.84% (33/38) | 100.00% (4/4) | 75.00% (6/8) |
| `app/routers/task_router.py` | 75.00% (228/304) | 95.00% (19/20) | 70.73% (58/82) |
| `app/services/ai/activity.py` | 95.00% (19/20) | 100.00% (2/2) | 50.00% (1/2) |
| `app/services/ai/feature.py` | 100.00% (3/3) | 100.00% (1/1) | 100.00% (0/0) |
| `app/services/ai/gemini.py` | 84.96% (96/113) | 100.00% (6/6) | 50.00% (12/24) |
| `app/services/ai/key_crypto.py` | 80.00% (24/30) | 66.67% (2/3) | 50.00% (1/2) |
| `app/services/ai/key_repository.py` | 64.58% (31/48) | 80.00% (4/5) | 33.33% (4/12) |
| `app/services/ai/key_service.py` | 77.08% (37/48) | 100.00% (8/8) | 41.67% (5/12) |
| `app/services/ai/project_runs.py` | 76.35% (184/241) | 100.00% (17/17) | 50.00% (48/96) |
| `app/services/ai/provider.py` | 77.78% (70/90) | 100.00% (4/4) | 65.62% (21/32) |
| `app/services/ai/run_repository.py` | 86.43% (172/199) | 88.89% (16/18) | 68.33% (41/60) |
| `app/services/extraction/attachments.py` | 75.00% (27/36) | 100.00% (4/4) | 60.00% (6/10) |
| `app/services/extraction/repository.py` | 70.65% (130/184) | 83.33% (10/12) | 58.93% (33/56) |
| `app/services/extraction/service.py` | 54.65% (47/86) | 62.50% (5/8) | 43.33% (13/30) |
| `app/services/storage/backblaze.py` | 79.07% (34/43) | 80.00% (4/5) | 50.00% (2/4) |
| `app/services/storage/uploads.py` | 76.92% (10/13) | 100.00% (1/1) | 75.00% (3/4) |
| **Total (extract-task BE — 17 files)** | **76.65% (1152/1503)** | **90.76% (108/119)** | **58.53% (254/434)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component extract-task
```
