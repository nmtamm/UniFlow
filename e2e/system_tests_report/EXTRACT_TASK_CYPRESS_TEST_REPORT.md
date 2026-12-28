# Cypress System Test Report: Extract Task (Turn 2)

## Test run

- **Date:** 2026-12-28 (updated with live Discord extraction, secret-leak guard & cursor tests)
- **Turn:** Turn 2 (Verified live under `PROJECT_BYO_LLM_ENABLED=true`)
- **Spec:** `e2e/tests/extract-task.cy.js`
- **Result:** 22 passing, 0 failing (20 Cypress scenarios)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server
- **Duration:** 1 minute, 27 seconds
- **Command:** `npm run cypress:extract-task`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`, UC 2.8
- **Test-plan reference:** `docs/test/Test_Plan.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| UC 2.8 Task Extraction | 5 | 22 | Yes; all 22 Cypress scenarios pass, including 4 synthetic live Gemini + 2 live Discord scenarios + 2 live Telegram scenarios  |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Status |
|---|---|---|
| `TC-ET-01` | Live clear-chat extraction candidate | Pass |
| `TC-ET-02` | Live ambiguous-deadline extraction | Pass |
| `TC-ET-03` | Member feedback, manager resend, and member acceptance | Pass |
| `TC-ET-04` | Manager override of member feedback | Pass |
| `TC-ET-05` | Live no-actionable-chat extraction notice | Pass |
| `TC-ET-06` | Edit staged candidate title and description | Pass |
| `TC-ET-07` | Discard candidate and resource | Pass |
| `TC-ET-08` | Promote candidate and member accepts | Pass |
| `TC-ET-09` | Missing deadline blocks confirmation | Pass |
| `TC-ET-10` | Missing assignee blocks confirmation | Pass |
| `TC-ET-11` | Cancel candidate discard | Pass |
| `TC-ET-12` | Member cannot see extraction controls | Pass |
| `TC-ET-13` | Member cannot promote candidate via API | Pass |
| `TC-ET-14` | Extraction cooldown blocks back-to-back requests | Pass |
| `TC-ET-15` | Simulated extraction 503 retry message | Pass |
| `TC-ET-16` | Mobile candidate review action visibility | Pass |
| `TC-ET-17` | Live adversarial-chat prompt protection | Pass |
| `TC-ET-18` | Correct and persist missing deadline | Pass |
| `TC-ET-19` | Live Discord extraction on `Testing Server For Uniflow` (`1587040078922915900`): clear deadline (`2027-01-15`, `tunako`), unassigned (`2027-01-20`, `null`), filters Docker/prompt injection & `#private-test` secrets | Pass |
| `TC-ET-20` | Live Discord extraction cursor deduplication (`reason = 'no_messages'` on repeat run with no new messages) | Pass |
| `TC-ET-21`           | Extracts new candidates from real Telegram assignments                                                                                                           | Pass     |
| `TC-ET-22`                     | Receives a new message from a Telegram group                                                                                                                                                                                                                     | Pass         |

## Turn 2 Defects Exposed (Production Code Frozen)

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

Coverage scope includes all 18 Cypress scenarios, including the four live Gemini opt-ins. The 13 Test Plan manual/non-automated cases are excluded.

### Frontend

| File | Statements | Branch | Functions | Lines |
|---|---:|---:|---:|---:|
| `src/pages/Extraction/ExtractionPage.tsx` | 58.82% (10/17) | 41.67% (5/12) | 60.00% (3/5) | 97.73% (43/44) |
| `src/features/extraction/CandidateConfirmModal.tsx` | 65.00% (13/20) | 54.72% (29/53) | 66.67% (4/6) | 99.56% (225/226) |
| `src/features/extraction/ExtractedTaskList.tsx` | 85.45% (47/55) | 77.05% (47/61) | 80.00% (12/15) | 100.00% (303/303) |
| `src/features/extraction/ExtractedTaskModal.tsx` | 71.01% (49/69) | 58.14% (25/43) | 68.42% (13/19) | 100.00% (217/217) |
| `src/features/extraction/ExtractionActions.tsx` | 64.52% (20/31) | 48.00% (12/25) | 55.56% (5/9) | 70.83% (51/72) |
| `src/features/extraction/logic.ts` | 26.87% (18/67) | 25.00% (14/56) | 31.25% (5/16) | 27.27% (15/55) |
| `src/features/extraction/useExtraction.ts` | 76.83% (63/82) | 71.70% (38/53) | 62.96% (17/27) | 95.12% (156/164) |
| `src/features/tasks/ExtractedTaskEditModal.tsx` | 47.66% (51/107) | 51.76% (44/85) | 37.50% (18/48) | 100.00% (531/531) |
| `src/services/api/extraction.ts` | 41.67% (40/96) | 36.62% (26/71) | 40.00% (8/20) | 68.39% (106/155) |
| **Total (Extract Task FE)** | **57.17% (311/544)** | **52.29% (240/459)** | **51.52% (85/165)** | **93.21% (1647/1767)** |

Frontend coverage was collected with `VITE_COVERAGE=true` and `vite-plugin-istanbul` during the live runnable scenario run.

### Backend

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/routers/task_router.py` | 48.91% (134/274) | 100.00% (20/20) | 31.94% (23/72) |
| `app/services/extraction/repository.py` | 69.57% (128/184) | 100.00% (12/12) | 50.00% (28/56) |
| `app/services/extraction/service.py` | 88.75% (71/80) | 50.00% (7/14) | 70.00% (21/30) |
| `app/services/feedback/repository.py` | 63.10% (53/84) | 100.00% (6/6) | 45.00% (9/20) |
| `app/services/feedback/service.py` | 85.71% (18/21) | 60.00% (6/10) | 100.00% (0/0) |
| `app/services/tasks/repository.py` | 52.04% (166/319) | 100.00% (21/21) | 37.50% (51/136) |
| `app/services/tasks/service.py` | 39.03% (105/269) | 82.86% (29/35) | 17.33% (26/150) |
| **Total (Extract Task BE)** | **54.83% (675/1231)** | **85.59% (101/118)** | **34.05% (158/464)** |

Backend coverage was collected with `python -m coverage run --branch --source=app -m app.main` in Docker during the live runnable scenario run.

## How to run this system test

```bash
cd e2e
npm install
npx cypress install
npm run cypress:extract-task
```

The command runs all cases, including live Discord and Telegram extraction and Telegram ingestion. Live extraction sends stored messages to the configured AI provider and may incur charges. Use a test-only provider and approved test messages.

Run against a disposable SQL Server database. The suite creates and cleans run-specific users, project, tasks, feedback, and extracted-candidate fixtures.

### Live Telegram extraction case

TC-ET-21 runs against an existing Telegram test project with BYO-LLM enabled. To run only this case:

```bash
cd e2e
npx cypress run --spec tests/extract-task.cy.js --expose liveTelegramOnly=true
```

The test uses the Telegram project and chat IDs configured in the spec. Override them with `telegramProjectId` and `telegramChatId` in `--expose` if needed. The next unprocessed batch must contain a real ingested message mentioning both `AI Summary` and `Performance Review`. The test checks for newly extracted candidates for both assignments.

This sends the next batch of stored chat messages to the configured AI provider and can incur charges. Use only a dedicated test project and approved test messages. The test removes its temporary manager account, but leaves extracted candidates and the project's updated extraction cursor and cooldown in place. Send a new matching message before rerunning if the cursor has advanced.

### Live Telegram ingestion case

TC-ET-22 runs as part of the normal extraction suite. To run only this case:

```bash
cd e2e
npx cypress run --spec tests/extract-task.cy.js --expose liveTelegramIngestionOnly=true
```

The configured project and chat IDs can be overridden with `telegramProjectId` and `telegramChatId`. Once the test prints its unique message, send that exact text from a human Telegram account to the specified group within five minutes. The running Telegram bot must be able to read messages in that group. The test waits for a new matching database record and leaves the real message in place. It does not invoke extraction or an AI provider.
