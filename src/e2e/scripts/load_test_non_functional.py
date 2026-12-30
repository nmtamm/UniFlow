"""
PA5 Non-Functional Performance Efficiency Load Test (Test Plan 2.2.3)
Simulates 50 concurrent virtual users (100 requests per endpoint) against
the live local FastAPI backend + local SQL Server across:
  1. In-Chat Commands:   GET /api/tasks, GET /api/summaries
  2. Performance Review: GET /api/{uid}/projects/1/performance-cycles, .../1/tracking
  3. Add Project:        GET /api/{uid}/projects/check-existence, POST /api/users/autocomplete
Target (Test Plan 2.2.3): average response latency < 500 ms, 0% server errors.
"""
import concurrent.futures
import json
import statistics
import time
import urllib.error
import urllib.request

from app.database.database_connection import get_db_connection
from app.utils.auth_token import create_access_token

BASE = "http://127.0.0.1:8000/api"
CONCURRENCY = 50
TOTAL_REQUESTS = 100


def percentile(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((p / 100.0) * (len(sorted_vals) - 1)))))
    return sorted_vals[idx]


def bench_endpoint(name: str, method: str, url: str, headers: dict[str, str], expected_status: int = 200):
    latencies_ms: list[float] = []
    errors = 0

    def one_call(_):
        t0 = time.perf_counter()
        req = urllib.request.Request(url, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                resp.read()
                dt = (time.perf_counter() - t0) * 1000.0
                return resp.status == expected_status, dt
        except urllib.error.HTTPError as exc:
            dt = (time.perf_counter() - t0) * 1000.0
            return exc.code == expected_status, dt
        except Exception:
            dt = (time.perf_counter() - t0) * 1000.0
            return False, dt

    wall_start = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
        for ok, dt in pool.map(one_call, range(TOTAL_REQUESTS)):
            latencies_ms.append(dt)
            if not ok:
                errors += 1
    wall_s = time.perf_counter() - wall_start

    latencies_ms.sort()
    avg_ms = statistics.mean(latencies_ms)
    p95_ms = percentile(latencies_ms, 95)
    p99_ms = percentile(latencies_ms, 99)
    max_ms = max(latencies_ms)
    rps = TOTAL_REQUESTS / wall_s if wall_s > 0 else 0.0
    err_pct = 100.0 * errors / TOTAL_REQUESTS
    status = "PASS" if (avg_ms < 500.0 and errors == 0) else "FAIL"
    print(
        f"{name:44s} | N={TOTAL_REQUESTS} VU={CONCURRENCY} | avg={avg_ms:6.1f}ms | p95={p95_ms:6.1f}ms | p99={p99_ms:6.1f}ms | max={max_ms:6.1f}ms | rps={rps:5.1f} | err={err_pct:4.1f}% | {status}"
    )
    return {
        "name": name,
        "requests": TOTAL_REQUESTS,
        "concurrency": CONCURRENCY,
        "avg_ms": round(avg_ms, 1),
        "p95_ms": round(p95_ms, 1),
        "p99_ms": round(p99_ms, 1),
        "max_ms": round(max_ms, 1),
        "rps": round(rps, 1),
        "error_rate_pct": round(err_pct, 1),
        "status": status,
    }


def main():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("SELECT TOP 1 pm.user_id, pm.messaging_account_id, p.server_id FROM Project_Member pm JOIN Project p ON p.id = pm.project_id WHERE pm.project_id = 1 AND pm.role_id = 1")
    mgr_id, msg_acc_id, server_id = cur.fetchone()
    cur.execute("SELECT TOP 1 id FROM Performance_Cycle WHERE project_id = 1 ORDER BY id ASC")
    cycle_id = cur.fetchone()[0]
    conn.close()

    token = create_access_token(int(mgr_id))
    auth = {"Authorization": f"Bearer {token}"}

    targets = [
        ("In-Chat: GET /api/tasks", "GET", f"{BASE}/tasks?messaging_account_id={msg_acc_id}&server_id={server_id}", {}),
        ("In-Chat: GET /api/summaries", "GET", f"{BASE}/summaries?messaging_account_id={msg_acc_id}&server_id={server_id}", {}),
        ("Perf Review: GET /performance-cycles", "GET", f"{BASE}/{mgr_id}/projects/1/performance-cycles", auth),
        ("Perf Review: GET /performance-cycles/tracking", "GET", f"{BASE}/{mgr_id}/projects/1/performance-cycles/{cycle_id}/tracking", auth),
        ("Add Project: GET /projects/check-existence", "GET", f"{BASE}/{mgr_id}/projects/check-existence?server_id={server_id}", auth),
        ("Add Project: POST /users/autocomplete", "POST", f"{BASE}/users/autocomplete?query=a", {}),
    ]

    print(f"=== PA5 Performance Efficiency Load Test (VU={CONCURRENCY}, N={TOTAL_REQUESTS}/endpoint, Target avg < 500ms) ===")
    results = [bench_endpoint(*t) for t in targets]
    print("JSON_SUMMARY=" + json.dumps(results))


if __name__ == "__main__":
    main()
