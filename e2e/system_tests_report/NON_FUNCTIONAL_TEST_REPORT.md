# Non-Functional Test Report (Add Project, Performance Review, In-Chat Commands)

## Test run

- **Date:** 2026-12-22
- **Turn:** Turn 1 (Production code frozen — real defect recorded as `FAIL`)
- **Scope:** Add Project (`F07`), Performance Review (`F22`), In-Chat Command Execution (`F23`)
- **Specs / Scripts:**
  - `e2e/tests/non-functional.cy.js` (Security, Reliability, Usability, Compatibility): **6 passing, 1 failing (1 real BE Security/RBAC defect)**
  - `e2e/scripts/load_test_non_functional.py` (Performance Efficiency, 50 concurrent VUs, 100 requests/endpoint): **6 passing, 0 failing**
- **Combined Result:** **12 passing, 1 failing** (13 total non-functional checks)
- **Database:** Microsoft SQL Server (`local-mssql`, `UniFlowDB`)

## 1. Security, Reliability, Usability & Compatibility (`e2e/tests/non-functional.cy.js`)

| ID | Test Plan Category | Scope | Scenario | Expected | Actual | Status |
|---|---|---|---|---|---|---|
| `NFR-SEC-01` | 2.2.1 Security (RBAC Audit) | Performance Review | Audit all 8 Manager-only endpoints with Unauth, Member, and Outsider tokens | Unauth `401`, Member `403`, Outsider `403` | Unauth `401` and Member `403` passed; **Outsider returned `500 Internal Server Error`** (`AttributeError: 'NoneType' object has no attribute 'lower'` at `services/performance_review/service.py:269`) | **Fail** (Real BE Defect) |
| `NFR-SEC-02` | 2.2.1 Security (SQL Injection) | In-Chat & Add Project | Send 3 SQLi payloads (`' OR '1'='1`, `1; DROP TABLE [User]; --`, `' UNION SELECT ...`) to `/api/tasks`, `/api/summaries`, `/check-existence`, `/users/autocomplete` | Parameterized queries block injection with zero `500` and zero data leakage | Zero `500` responses; `/api/tasks` returned non-member notice, `/api/summaries` returned `404`, `/check-existence` returned `{exists: false}`, `/users/autocomplete` returned `[]` | **Pass** |
| `NFR-SEC-03` | 2.2.1 Security (XSS Neutralization) | Performance Review | Persist `<script>window.__xssExecuted = true;</script><img src=x onerror=...>` in manager review markdown and open Final Report in browser | Markdown renderer sanitizes HTML; `window.__xssExecuted` remains `undefined` | Final Report rendered cleanly; `window.__xssExecuted` remained `undefined` | **Pass** |
| `NFR-REL-01` | 2.2.2 Reliability (3rd-Party Failure) | Add Project | Simulate `500` from Discord members API during Add Project setup | UI displays `.form-error`, disables `Review assignments`, and creates `0` orphan rows in `[Project]` | `.form-error` rendered, button disabled, SQL verified `0` rows in `[Project]` | **Pass** |
| `NFR-REL-02` | 2.2.2 Reliability (State Integrity) | Performance Review | Attempt late `PUT /reviews/self` on an already `completed` cycle | Rejected with `409 Conflict` and DB cycle remains `completed` | Returned `409`; SQL confirmed `[Performance_Cycle].[status] = 'completed'` | **Pass** |
| `NFR-USA-01` | 2.2.4 Usability (Keyboard & ARIA) | Add Project & Performance Review | Verify `[role="dialog"]`, `Enter` to confirm Discard & Exit on `ServerModal`, and `Escape` to close `CreateCycleModal` | Modals expose `[role="dialog"]` and respond cleanly to `Enter` / `Escape` | Both modals exposed `[role="dialog"]` and closed via keyboard shortcuts | **Pass** |
| `NFR-CMP-01` | 2.2.5 Compatibility (Responsive) | Performance Review | Render `/performance-review` at Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) | Primary heading and `Create Review Cycle` visible with no excessive horizontal overflow (`<= 20px`) | All 3 viewports rendered cleanly with primary controls visible and no layout overflow | **Pass** |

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

## 3. Turn 1 Defect Exposed (Production Code Frozen)

- **`NFR-SEC-01` (`src/backend/app/services/performance_review/service.py:269`):** `PerformanceReviewService.require_manager()` executes `if role.lower() != "manager":` without handling `role is None`. When an authenticated non-member (outsider) calls any Manager-only Performance Review endpoint, the backend raises `AttributeError: 'NoneType' object has no attribute 'lower'` and returns HTTP `500 Internal Server Error` instead of `403 Forbidden`.
