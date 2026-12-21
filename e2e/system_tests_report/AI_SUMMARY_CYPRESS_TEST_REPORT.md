# Cypress System Test Report: AI Summary (Turn 1)

## Test run

- **Date:** 2026-12-21
- **Turn:** Turn 1 (Production code frozen — real defects recorded as `FAIL`)
- **Spec:** `e2e/tests/ai-summary.cy.js`
- **Result:** 10 passing, 3 failing (13 total scenarios)
- **Runtime:** Docker backend container (`backendcontainer`), Vite dev server, Cypress 15.21.2 / Electron 138 (headless)
- **Database:** Microsoft SQL Server (isolated temporary `[Project]`, `[Project_Member]`, `[Summary]`, and `[User]` fixtures cleaned up after run)
- **Command:** `npm run cypress:ai-summary`

## Use cases and scenario count

| Use case | Minimum required scenarios (PA5 c.2) | Automated scenarios | Requirement met? |
|---|---:|---:|---|
| F08 / UC 2.5 Intelligent Chat Summarization | 5 | 13 | Yes |

## Scenario-to-feature mapping

| Scenario | Feature / Flow exercised | Turn 1 Status |
|---|---|---|
| `TC-AS-01` | Empty state when no summary checkpoints exist | Pass |
| `TC-AS-02` | Chronological checkpoint fetch, auto-select latest, Markdown table rendering | Pass |
| `TC-AS-03` | `Rendered` / `Raw` view toggle, external link rendering, `Copy`, `Download .md` | Pass |
| `TC-AS-04` | Checkpoint history navigation (card click, `Enter` key, `Oldest` / `Latest` jump) | Pass |
| `TC-AS-05` | Search filter preserving `Latest` badge on latest checkpoint | **Fail** (Real UI bug) |
| `TC-AS-06` | `Summarize` button UI trigger and status toast notification | Pass |
| `TC-AS-07` | Live LLM cooldown restriction enforcement (`llm_cooldown_minutes`) | Pass |
| `TC-AS-08` | Duplicate run guard when `summarization_status = 'processing'` | Pass |
| `TC-AS-09` | Persistent `FailureCallout` display on summarization API `503` error | **Fail** (Real UI bug) |
| `TC-AS-10` | `Up to date` sync indicator, empty search message, and `Clear search` | Pass |
| `TC-AS-11` | Member + Manager role access to `/summary` and `404` on unknown project | Pass |
| `TC-AS-12` | Telegram `GET /api/summaries` RBAC (`200` member, `403` outsider, `404` unknown server) | Pass |
| `TC-AS-13` | Live Telegram `POST /summarize` pipeline execution | **Fail** (Real BE bug) |

## Turn 1 Defects Exposed (Production Code Frozen)

1. **`TC-AS-05` (`CheckpointCarousel.tsx:277`)**: When `searchQuery` is active and filters `checkpoints`, `isLatest` is computed using `idx === checkpoints.length - 1` (the filtered array index compared against the unfiltered array length) instead of `cp.isLatest`, causing the `Latest` badge (`.checkpoint-latest-tag`) to disappear from the latest checkpoint when filtered.
2. **`TC-AS-09` (`useSummaryScreen.ts:59,241-248`)**: `summarizeMutation.onError` only triggers a transient toast and never calls `setFailure(...)`, so `SummaryCard.tsx` never renders the persistent `FailureCallout` (`.summary-quota[role="status"]`) on API failure.
3. **`TC-AS-13` (`services/summaries/service.py:133`)**: `SummaryService.summarize()` calls `MessagingService().get_telegram_messages(server_id, latestTimestamp)` **without `await`** even though `get_telegram_messages` is `async def`, raising `TypeError: object of type 'coroutine' has no len()` (HTTP `500`) and leaving `summarization_status = 'processing'` because `summarize()` lacks a `try/finally` status reset.
4. **Observation (`summary_router.py:89-112`)**: In `legacy_summarize_project`, `ProjectService().llm_call_enabled(project_id)` runs before the `summarization_status == AutoServiceStatus.PROCESSING` check and already returns `False` when `summarization_status == 'processing'`, so the endpoint returns `"Summarization skipped due to LLM call restrictions."` (with `status="processing"`) rather than reaching line 108 (`"Summarization is already in progress."`).

## System Test Code Coverage (PA5 c.3 — Measured Separately)

### Frontend System Test Coverage (`vite-plugin-istanbul` + `nyc`)

| File | Statements | Branch | Functions (Methods) | Lines |
|---|---:|---:|---:|---:|
| `src/pages/Summary/SummaryPage.tsx` | 100.00% | 100.00% | 100.00% | 100.00% |
| `src/features/extraction/MarkdownDocument.tsx` | 100.00% | 100.00% | 100.00% | 100.00% |
| `src/features/extraction/SummaryCard.tsx` | 87.03% | 66.66% | 63.63% | 93.61% |
| `src/features/extraction/useSummaryScreen.ts` | 85.18% | 61.01% | 80.95% | 87.01% |
| `src/services/api/summary.ts` | 85.71% | 50.00% | 100.00% | 85.71% |
| `src/features/extraction/CheckpointCarousel.tsx` | 78.15% | 69.11% | 88.46% | 84.76% |
| **Total (AI Summary FE)** | **83.15%** | **65.51%** | **83.07%** | **87.75%** |

### Backend System Test Coverage (`coverage.py --branch` + Python AST in Docker)

| File | Statements | Method (AST) | Branch |
|---|---:|---:|---:|
| `app/schemas/summary.py` | 100.00% (42/42) | 100.00% (0/0) | 100.00% (0/0) |
| `app/routers/summary_router.py` | 81.03% (47/58) | 100.00% (4/4) | 55.00% (11/20) |
| `app/services/summaries/service.py` | 79.10% (53/67) | 36.36% (4/11) | 33.33% (4/12) |
| `app/services/summaries/repository.py` | 74.58% (44/59) | 62.50% (5/8) | 50.00% (6/12) |
| `app/error/summary.py` | 33.33% (2/6) | 0.00% (0/1) | 100.00% (0/0) |
| **Total (AI Summary BE)** | **81.03% (188/232)** | **54.17% (13/24)** *(72.22% non-stub)* | **47.73% (21/44)** |

> **Note on Backend System Coverage:** Adding `TC-AS-13` (live Telegram `POST /summarize`) exercises `summary_router.py:114-118`, `SummaryService.summarize()` up to line 141, `SummaryRepository.connection()`, and `SummaryRepository.locked()` (`sp_getapplock`/`sp_releaseapplock`), raising Backend System Statement Coverage from **62.20%** to **81.03%** (`PASS >= 80%`). The remaining uncovered lines (`insert_summary`, `save`, Gemini loop, and `SummaryError`) are blocked by the Turn 1 missing-`await` bug in `service.py:133` and are already covered in Turn 1 Unit Tests (`test_unit_ai_summary.py`).

## How to run this system test

### 1. Start the Backend and Frontend

From `src/backend` (official Docker workflow from `src/backend/README.md`; `coverage` is included in `requirements.txt`):

```powershell
docker build -t backend .
docker run --rm -d --name backendcontainer -p 8000:8000 --network uniflow-network -v "${PWD}:/app" backend
```

From `src/frontend` (set `$env:VITE_COVERAGE="true"` if collecting frontend Istanbul coverage):

```powershell
npm run dev -- --port 5173
```

When finished, stop the container with `docker stop backendcontainer`.

### 2. Run Cypress

```powershell
cd e2e
npm install
npx cypress install
npm run cypress:ai-summary
```
