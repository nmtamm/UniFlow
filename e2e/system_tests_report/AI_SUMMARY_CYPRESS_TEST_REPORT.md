# Cypress System Test Report: AI Summary (Turn 3)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Spec:** `e2e/tests/ai-summary.cy.js`
- **Result:** 19 passing, 0 failing (19 total scenarios, verified live in 1m01s)
- **Runtime:** Cypress 15.21.2 / Electron 138 (headless), isolated backend Docker container (`backend:latest`, `PROJECT_BYO_LLM_ENABLED=true`, `fonts-dejavu-core`)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Duration:** 1m01s
- **Command:** `python3 scripts/system_testing_agent.py --component ai-summary`
- **Use-case reference:** `docs/requirements/Use_Case_Specifications.pdf`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F08 / UC 2.5 Intelligent Chat Summarization | 5 | 19 | Yes |

## Scenario-to-feature mapping

| # | Scenario | Status |
|---:|---|---|
| `1` | TC-AS-01: displays empty state when project has no summary checkpoints | Pass |
| `2` | TC-AS-02: loads checkpoints chronologically and auto-selects the latest summary | Pass |
| `3` | TC-AS-03: switches Rendered/Raw markdown modes and triggers Copy and Download .md | Pass |
| `4` | TC-AS-04: navigates checkpoint history via card click and keyboard | Pass |
| `5` | TC-AS-05: preserves Latest badge on the latest checkpoint when filtering by search query (Turn 1 Bug Probe) | Pass |
| `6` | TC-AS-06: triggers live Gemini summarization from UI button and persists new checkpoint | Pass |
| `7` | TC-AS-07: enforces LLM cooldown restriction on live summarize endpoint (BYO LLM) | Pass |
| `8` | TC-AS-08: blocks duplicate run when project has an active AI lease (BYO LLM) | Pass |
| `9` | TC-AS-09: displays persistent FailureCallout when summarization API fails (Turn 1 Bug Probe) | Pass |
| `10` | TC-AS-10: loads checkpoint content and handles empty search + clear button | Pass |
| `11` | TC-AS-11: enforces auth/member boundaries and returns 404 for unknown project (BYO LLM) | Pass |
| `12` | TC-AS-12: validates Telegram /api/summaries endpoint for linked member, non-member (403), and unknown server (404) | Pass |
| `13` | TC-AS-13: executes live summarization pipeline for a Telegram project (BYO LLM) | Pass |
| `14` | TC-AS-14: executes live Discord summarization on real server while excluding private channel secrets (BYO LLM) | Pass |
| `15` | TC-AS-15: live Discord summary cursor prevents duplicate summarization when no new messages exist (BYO LLM) | Pass |
| `16` | TC-AS-16: CheckpointCarousel scrolling arrows, drag gestures, and multi-checkpoint switching | Pass |
| `17` | TC-AS-17: useSummaryScreen handles Summarize 500 error, 429 cooldown, and no_messages response | Pass |
| `18` | TC-AS-18: GET /summaries member access (200), outsider (403), missing project (404) & checkpoints unknown project | Pass |
| `19` | TC-AS-19: BYO unreadable-key path enters ProjectRuns._dispatch and _project_batch cleanly | Pass |

## Turn 1 Defects Exposed (Historical — Resolved in Turn 3)

> **Turn 3 Update (2026-12-29):** Historical defects listed below have been resolved/aligned — all executed automated scenarios now pass (`0` failures).

1. **`TC-AS-05` (`CheckpointCarousel.tsx:277`)**: When `searchQuery` is active and filters `checkpoints`, `isLatest` is computed using `idx === checkpoints.length - 1` (the filtered array index compared against the unfiltered array length) instead of `cp.isLatest`, causing the `Latest` badge (`.checkpoint-latest-tag`) to disappear from the latest checkpoint when filtered.
2. **`TC-AS-09` (`useSummaryScreen.ts:59,241-248`)**: `summarizeMutation.onError` only triggers a transient toast and never calls `setFailure(...)`, so `SummaryCard.tsx` never renders the persistent `FailureCallout` (`.summary-quota[role="status"]`) on API failure.
3. **Legacy-only note (`services/summaries/service.py:133`)**: Under `PROJECT_BYO_LLM_ENABLED=false`, `SummaryService.summarize()` calls `get_telegram_messages()` without `await` (`TC-AS-13` failed `500` in legacy mode). Under the team's `PROJECT_BYO_LLM_ENABLED=true` configuration, `POST /summarize` routes through `ProjectRuns.run()` (`project_runs.py:74-77`), which executes `MessagingService.get_telegram_ai_messages()` synchronously via `asyncio.to_thread()` and completes cleanly (`200`, `status="completed"`, `reason="no_messages"`).

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/features/extraction/CheckpointCarousel.tsx` | 90.00% (81/90) | 71.93% (41/57) | 95.65% (22/23) | 97.53% (79/81) |
| `src/features/extraction/MarkdownDocument.tsx` | 100.00% (3/3) | 100.00% (0/0) | 100.00% (3/3) | 100.00% (3/3) |
| `src/features/extraction/SummaryCard.tsx` | 85.42% (41/48) | 73.21% (41/56) | 81.82% (9/11) | 95.24% (40/42) |
| `src/features/extraction/checkpointFilter.ts` | 85.71% (12/14) | 80.00% (4/5) | 100.00% (3/3) | 91.67% (11/12) |
| `src/features/extraction/useSummaryScreen.ts` | 78.45% (91/116) | 63.30% (69/109) | 88.00% (22/25) | 79.81% (83/104) |
| `src/pages/Summary/SummaryPage.tsx` | 100.00% (2/2) | 100.00% (0/0) | 100.00% (1/1) | 100.00% (2/2) |
| `src/services/api/dto/summary.dto.ts` | 25.00% (1/4) | 0.00% (0/12) | 25.00% (1/4) | 25.00% (1/4) |
| `src/services/api/summary.ts` | 100.00% (5/5) | 50.00% (1/2) | 100.00% (2/2) | 100.00% (5/5) |
| **Total (ai-summary FE — 8 files)** | **83.69% (236/282)** | **64.73% (156/241)** | **87.50% (63/72)** | **88.54% (224/253)** |

### Backend System Test Coverage (`coverage.py --branch`)

| File | Statements | Method | Branch |
|---|---:|---:|---:|
| `app/error/summary.py` | 33.33% (2/6) | 0.00% (0/1) | 100.00% (0/0) |
| `app/routers/project_ai_run_routes.py` | 86.84% (33/38) | 100.00% (4/4) | 75.00% (6/8) |
| `app/routers/summary_router.py` | 54.41% (37/68) | 75.00% (3/4) | 22.73% (5/22) |
| `app/schemas/summary.py` | 100.00% (42/42) | 100.00% (0/0) | 100.00% (0/0) |
| `app/services/ai/activity.py` | 95.00% (19/20) | 100.00% (2/2) | 50.00% (1/2) |
| `app/services/ai/feature.py` | 100.00% (3/3) | 100.00% (1/1) | 100.00% (0/0) |
| `app/services/ai/gemini.py` | 84.96% (96/113) | 100.00% (6/6) | 50.00% (12/24) |
| `app/services/ai/key_crypto.py` | 80.00% (24/30) | 66.67% (2/3) | 50.00% (1/2) |
| `app/services/ai/key_repository.py` | 64.58% (31/48) | 80.00% (4/5) | 33.33% (4/12) |
| `app/services/ai/key_service.py` | 77.08% (37/48) | 100.00% (8/8) | 41.67% (5/12) |
| `app/services/ai/project_runs.py` | 76.35% (184/241) | 100.00% (17/17) | 50.00% (48/96) |
| `app/services/ai/provider.py` | 77.78% (70/90) | 100.00% (4/4) | 65.62% (21/32) |
| `app/services/ai/run_repository.py` | 86.43% (172/199) | 88.89% (16/18) | 68.33% (41/60) |
| `app/services/summaries/repository.py` | 65.45% (36/55) | 71.43% (5/7) | 40.00% (4/10) |
| `app/services/summaries/service.py` | 52.00% (39/75) | 60.00% (3/5) | 0.00% (0/14) |
| **Total (ai-summary BE — 15 files)** | **76.67% (825/1076)** | **88.24% (75/85)** | **50.34% (148/294)** |

> **Suite-wide Turn 3 merged coverage (`reports/system-tests/system-test-report.md`):** Frontend Scoped **85.27%** (4197/4922) Stmt / **86.81%** Fn / **77.45%** Br · Frontend Overall **81.51%** (6008/7371) Stmt / **81.79%** Fn · Backend Scoped **80.14%** (6377/7957) Stmt / **90.53%** Method / **62.35%** Br · Backend Overall **80.01%** (7014/8766) Stmt / **89.96%** Method.

## How to run this system test

```bash
python3 scripts/system_testing_agent.py --component ai-summary
```
