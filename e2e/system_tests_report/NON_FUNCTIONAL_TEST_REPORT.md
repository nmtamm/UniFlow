# Non-Functional Test Report (Add Project, Performance Review, In-Chat Commands & Auth)

## Test run

- **Date:** 2026-12-29
- **Turn:** Turn 3 (Post-merge `main` `2f83857`, >= 80% Statement & Method Coverage target)
- **Scope:** Add Project (`F07`), Performance Review (`F22`), In-Chat Command Execution (`F23`), Auth Token Hardening & Core Routes
- **Specs / Scripts:**
  - `e2e/tests/non-functional.cy.js` (Security, Reliability, Usability, Compatibility): **11 passing, 0 failing** (duration: 45s)
  - `e2e/scripts/load_test_non_functional.py` (Performance Efficiency, 50 concurrent VUs, 100 requests/endpoint): **6 passing, 0 failing**
- **Combined Result:** **17 passing, 0 failing** (17 total non-functional checks)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB` — isolated E2E test run; Remote DB untouched)
- **Command:** `python3 scripts/system_testing_agent.py --component non-functional`

## 1. Security, Reliability, Usability & Compatibility (`e2e/tests/non-functional.cy.js`)

| ID | Test Plan Category | Scope | Scenario | Expected | Actual | Status |
|---|---|---|---|---|---|---|
| `NFR-SEC-01` | 2.2.1 Security (RBAC Audit) | Performance Review | Audit Manager-only endpoints with Unauth, Member, and Outsider JWT tokens | Unauth `401`, Member `403` on manager-only routes, Outsider `403` | All RBAC guards enforced cleanly (`401`/`403`; self-export remains `200` for own report) | **Pass** |
| `NFR-SEC-02` | 2.2.1 Security (SQL Injection) | In-Chat & Add Project | Send 3 SQLi payloads to `/api/tasks`, `/api/summaries`, `/check-existence`, `/users/autocomplete` | Parameterized queries block injection with zero `500` and zero data leakage | Zero `500` responses; all payloads neutralized safely | **Pass** |
| `NFR-SEC-03` | 2.2.1 Security (XSS Neutralization) | Performance Review | Persist `<script>` and `onerror` payloads in manager review markdown and render Final Report | Markdown renderer sanitizes HTML; `window.__xssExecuted` remains `undefined` | Final Report rendered cleanly; `window.__xssExecuted` remained `undefined` | **Pass** |
| `NFR-SEC-04` | 2.2.1 Security (Auth Token & AI Activity) | Auth & AI Activity | Call `/api/ai/activity` and `/ai-keys` with missing, empty Bearer, no-dot, bad-signature, demo, and valid signed tokens | Invalid tokens return `401`; demo token rejected (`401`) on key route; valid token returns `200` with `Cache-Control: no-store` | All token validation checks passed; `/api/ai/activity` returned `200` with `Cache-Control: no-store` | **Pass** |
| `NFR-REL-01` | 2.2.2 Reliability (3rd-Party Failure) | Add Project | Simulate `500` from Discord members API during Add Project setup | UI displays `.form-error`, disables `Review assignments`, and creates `0` orphan rows | `.form-error` rendered, button disabled, SQL verified `0` orphan rows | **Pass** |
| `NFR-REL-02` | 2.2.2 Reliability (State Integrity) | Performance Review | Attempt late `PUT /reviews/self` on an already `completed` cycle | Rejected with `409 Conflict` and DB cycle remains `completed` | Returned `409 Conflict`; SQL confirmed `[Performance_Cycle].[status] = 'completed'` | **Pass** |
| `NFR-USA-01` | 2.2.4 Usability (Keyboard & ARIA) | Add Project & Performance Review | Verify `[role="dialog"]`, `Enter` to confirm Discard & Exit on `ServerModal`, and `Escape` to close `CreateCycleModal` | Modals expose `[role="dialog"]` and respond cleanly to `Enter` / `Escape` | Both modals exposed `[role="dialog"]` and closed via keyboard shortcuts | **Pass** |
| `NFR-CMP-01` | 2.2.5 Compatibility (Responsive) | Performance Review | Render `/performance-review` at Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) | Primary heading and `Create Review Cycle` visible with overflow `<= 20px` | All 3 viewports rendered cleanly without horizontal overflow | **Pass** |
| `NFR-CMP-02` | 2.2.5 Compatibility (Multi-Page Responsive Matrix) | All Core Routes | 2 public + 7 authenticated routes across Desktop, Laptop, Tablet, and Mobile (43 combinations) | Zero crash or horizontal overflow `> 20px` | All 43 route × viewport combinations passed cleanly | **Pass** |
| `NFR-CMP-03` | 2.2.5 Compatibility (Modal & Orientation) | Add Project & Performance Review | `AddProjectModal` and `CreateCycleModal` at Mobile Portrait (`390×844`) & Landscape (`844×390`) | Dialogs fit viewport bounds without horizontal clipping | Zero modal clipping detected in portrait or landscape | **Pass** |
| `NFR-CMP-04` | 2.2.5 Compatibility (Storage & Deep-Link Reload) | Auth & Core APIs | `sessionStorage`, SPA deep links, hard reload on `/performance-review`, UTF-8 JSON APIs | Session persists across navigation and reload; JSON content-type intact | Session persistence, reload recovery, and UTF-8 JSON verified | **Pass** |

## 2. Performance Efficiency — 50-VU Load Test (`e2e/scripts/load_test_non_functional.py`)

Target from `docs/test/Test_Plan.pdf` (Section 2.2.3): **50 concurrent virtual users, average response latency `< 500 ms`, `0%` errors**.

| ID | Feature | Endpoint | Requests | VUs | Avg (ms) | p95 (ms) | p99 (ms) | Max (ms) | Throughput (req/s) | Error % | Status |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `NFR-PERF-01` | In-Chat Commands | `GET /api/tasks` | 100 | 50 | 72.9 | 116.4 | 117.7 | 118.7 | 627.8 | 0.0% | **Pass** |
| `NFR-PERF-02` | In-Chat Commands | `GET /api/summaries` | 100 | 50 | 73.1 | 79.0 | 83.3 | 84.0 | 636.3 | 0.0% | **Pass** |
| `NFR-PERF-03` | Performance Review | `GET /performance-cycles` | 100 | 50 | 132.2 | 159.9 | 163.5 | 163.5 | 353.2 | 0.0% | **Pass** |
| `NFR-PERF-04` | Performance Review | `GET /performance-cycles/{id}/tracking` | 100 | 50 | 144.1 | 248.0 | 254.6 | 259.0 | 306.7 | 0.0% | **Pass** |
| `NFR-PERF-05` | Add Project | `GET /projects/check-existence` | 100 | 50 | 36.3 | 74.9 | 77.3 | 81.1 | 954.9 | 0.0% | **Pass** |
| `NFR-PERF-06` | Add Project | `POST /users/autocomplete` | 100 | 50 | 20.5 | 26.1 | 26.6 | 29.3 | 1856.3 | 0.0% | **Pass** |

## 3. Historical Turn 1 Defect (Resolved in Turn 2 / Turn 3)

- **`NFR-SEC-01` (`src/backend/app/services/performance_review/service.py`):** In Turn 1, `require_manager()` did not guard against `role is None` for outsiders, returning `500` instead of `403`. **Resolved** — Turn 2 and Turn 3 verify `11/11` NFR Cypress checks passing.
