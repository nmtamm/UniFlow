"""Run Cypress system tests and produce a consolidated report."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import queue
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

from .config import DEFAULT_REPORT_DIR, TESTS_DIR
from .coverage import (
    CoverageError,
    collect_backend,
    collect_frontend,
    merge_backend_snapshots,
    merge_frontend_raw_files,
    prepare_backend,
    snapshot_backend_json,
)
from .reporters import build_report, write_reports
from .runner import discover_specs, run_specs
from .services import ServiceError, build_frontend_template, managed_services


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--component", default="all", help="Spec name without .cy.js, or all (default).")
    group.add_argument("--all", action="store_true", help="Run all discovered system test specs.")
    parser.add_argument("--list", action="store_true", help="List available components without running tests.")
    parser.add_argument("--browser", default="electron", help="Cypress browser (default: electron).")
    parser.add_argument("--no-coverage", action="store_true", help="Skip agent coverage reporting.")
    parser.add_argument(
        "--existing-services", action="store_true",
        help="Use manually started services instead of launching dedicated services.",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="Parallel spec workers; each worker gets an isolated backend container (default: 1; recommended 4-6 on multi-core hosts).",
    )
    parser.add_argument("--retries", type=int, default=2, help="Auto-retries per spec on timeout/crash (default: 2).")
    parser.add_argument("--spec-timeout", type=int, default=600, help="Per-spec timeout in seconds (default: 600).")
    parser.add_argument(
        "--stall-timeout",
        type=int,
        default=180,
        help="Kill and retry a spec after this many seconds with no output (default: 180; 0 to disable).",
    )
    parser.add_argument("--resume", action="store_true", help="Resume from saved checkpoints in <report-dir>/.checkpoint.")
    parser.add_argument("--report-dir", type=Path, default=DEFAULT_REPORT_DIR, help="Output directory for reports.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    components = discover_specs()
    if args.list:
        for name in components:
            print(name)
        return 0 if components else 1
    component = "all" if args.all else args.component
    if component == "all":
        selected = list(components.items())
    else:
        requested = [item.strip() for item in component.split(",") if item.strip()]
        unknown = [item for item in requested if item not in components]
        if not requested or unknown:
            print(f"Unknown component {unknown or component!r}. Use --list to see available specs.", file=sys.stderr)
            return 2
        selected = [(item, components[item]) for item in requested]
    component_names = [name for name, _ in selected]
    specs = [spec for _, spec in selected]
    if not specs:
        print(f"No Cypress specs found in {TESTS_DIR}.", file=sys.stderr)
        return 1
    if any("," in spec for spec in specs):
        print("Cypress spec paths cannot contain commas.", file=sys.stderr)
        return 1

    if args.workers < 1:
        print("--workers must be >= 1.", file=sys.stderr)
        return 2
    if args.retries < 0:
        print("--retries must be >= 0.", file=sys.stderr)
        return 2
    if args.spec_timeout < 30:
        print("--spec-timeout must be >= 30.", file=sys.stderr)
        return 2
    if args.stall_timeout < 0:
        print("--stall-timeout must be >= 0.", file=sys.stderr)
        return 2

    report_dir = args.report_dir.resolve()
    coverage = {"enabled": not args.no_coverage, "frontend": None, "backend": None, "errors": []}
    result: dict = {}
    exit_code = 0

    def run_existing() -> tuple[dict, int]:
        if args.no_coverage:
            return run_specs(specs, args.browser, {}, timeout_seconds=args.spec_timeout * len(specs))
        try:
            container, process = prepare_backend(None)
        except CoverageError as exc:
            coverage["errors"].append(f"Backend preflight: {exc}")
            return {}, 0
        with tempfile.TemporaryDirectory(prefix="uniflow-system-coverage-") as tmp:
            raw_dir = Path(tmp) / "raw"
            frontend_dir = Path(tmp) / "frontend"
            run_env = {
                "UNIFLOW_COVERAGE_RAW_DIR": str(raw_dir),
                "UNIFLOW_COVERAGE_REPORT_DIR": str(frontend_dir),
            }
            run_result, run_exit = run_specs(specs, args.browser, run_env, timeout_seconds=args.spec_timeout * len(specs))
            if run_result.get("runs"):
                try:
                    coverage["frontend"] = collect_frontend(
                        raw_dir, frontend_dir, report_dir, component_names
                    )
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Frontend: {exc}")
                try:
                    coverage["backend"] = collect_backend(
                        container, process, report_dir, component_names
                    )
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Backend: {exc}")
            else:
                coverage["errors"].append("Coverage not collected because no specs ran.")
            return run_result, run_exit

    def _needs_retry(run_result: dict) -> bool:
        if run_result.get("timed_out") or run_result.get("error"):
            return True
        runs = run_result.get("runs") or []
        if not runs:
            return True
        return any(bool(r.get("error")) for r in runs)

    def _write_checkpoint(comp_dir: Path, payload: dict, fe_raw: Path | None, be_snap: dict | None) -> None:
        comp_dir.mkdir(parents=True, exist_ok=True)
        if fe_raw and fe_raw.is_file():
            shutil.copy2(fe_raw, comp_dir / "fe-coverage.json")
        if be_snap is not None:
            (comp_dir / "be-coverage.json").write_text(json.dumps(be_snap), encoding="utf-8")
        tmp_res = comp_dir / "result.json.tmp"
        tmp_res.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp_res.replace(comp_dir / "result.json")

    def run_managed_checkpointed() -> tuple[dict, int]:
        checkpoint_dir = report_dir / ".checkpoint"
        if not args.resume and checkpoint_dir.exists():
            shutil.rmtree(checkpoint_dir, ignore_errors=True)
        checkpoint_dir.mkdir(parents=True, exist_ok=True)

        print_lock = threading.Lock()
        pending: list[tuple[str, str]] = []
        for comp_name, spec_path in selected:
            res_file = checkpoint_dir / comp_name / "result.json"
            if args.resume and res_file.is_file():
                try:
                    cached = json.loads(res_file.read_text(encoding="utf-8"))
                    if cached.get("completed") and not _needs_retry(cached.get("result") or {}):
                        with print_lock:
                            print(f"[resume] Skipping checkpointed component: {comp_name}", flush=True)
                        continue
                except (OSError, ValueError):
                    pass
            pending.append((comp_name, spec_path))

        if pending:
            work_q: queue.Queue[tuple[str, str]] = queue.Queue()
            for item in pending:
                work_q.put(item)
            num_workers = min(args.workers, len(pending))
            with build_frontend_template(not args.no_coverage) as fe_template:
                def worker(worker_idx: int) -> None:
                    with managed_services(not args.no_coverage, frontend_template=fe_template) as service_env:
                        backend_info: tuple[str, dict] | None = None
                        if not args.no_coverage:
                            backend_info = prepare_backend(service_env.get("BACKEND_CONTAINER"))
                        while True:
                            try:
                                comp_name, spec_path = work_q.get_nowait()
                            except queue.Empty:
                                return
                            try:
                                max_attempts = args.retries + 1
                                final_payload = None
                                final_fe_raw: Path | None = None
                                final_be_snap: dict | None = None
                                tmp_cov_hold = None
                                for attempt in range(1, max_attempts + 1):
                                    if tmp_cov_hold is not None:
                                        tmp_cov_hold.cleanup()
                                        tmp_cov_hold = None
                                    with print_lock:
                                        print(
                                            f"[worker {worker_idx + 1}] Running {comp_name} (attempt {attempt}/{max_attempts})...",
                                            flush=True,
                                        )
                                    run_result: dict = {}
                                    run_exit = 1
                                    fe_raw_path: Path | None = None
                                    be_snap: dict | None = None
                                    if args.no_coverage:
                                        run_result, run_exit = run_specs(
                                            [spec_path],
                                            args.browser,
                                            service_env,
                                            timeout_seconds=args.spec_timeout,
                                            stall_timeout_seconds=args.stall_timeout or None,
                                        )
                                    else:
                                        tmp_cov_hold = tempfile.TemporaryDirectory(prefix=f"uniflow-cov-{comp_name}-")
                                        raw_dir = Path(tmp_cov_hold.name) / "raw"
                                        frontend_dir = Path(tmp_cov_hold.name) / "frontend"
                                        run_env = {
                                            **service_env,
                                            "UNIFLOW_COVERAGE_RAW_DIR": str(raw_dir),
                                            "UNIFLOW_COVERAGE_REPORT_DIR": str(frontend_dir),
                                        }
                                        run_result, run_exit = run_specs(
                                            [spec_path],
                                            args.browser,
                                            run_env,
                                            timeout_seconds=args.spec_timeout,
                                            stall_timeout_seconds=args.stall_timeout or None,
                                        )
                                        raw_out = raw_dir / "out.json"
                                        if raw_out.is_file():
                                            fe_raw_path = raw_out
                                        if run_result.get("runs") and backend_info is not None:
                                            try:
                                                be_snap = snapshot_backend_json(backend_info[0], backend_info[1])
                                            except CoverageError as exc:
                                                with print_lock:
                                                    coverage["errors"].append(f"Backend ({comp_name}): {exc}")

                                    final_payload = {
                                        "completed": not _needs_retry(run_result),
                                        "component": comp_name,
                                        "spec": spec_path,
                                        "exit_code": run_exit,
                                        "attempt": attempt,
                                        "result": run_result,
                                    }
                                    final_fe_raw = fe_raw_path
                                    final_be_snap = be_snap
                                    if not _needs_retry(run_result) or attempt == max_attempts:
                                        break
                                    with print_lock:
                                        print(
                                            f"[worker {worker_idx + 1}] Retrying {comp_name} after infrastructure/timeout error: "
                                            f"{run_result.get('error') or 'spec runner error'}",
                                            flush=True,
                                        )

                                if final_payload is not None:
                                    _write_checkpoint(checkpoint_dir / comp_name, final_payload, final_fe_raw, final_be_snap)
                                    runs = final_payload["result"].get("runs") or []
                                    passed = sum((r.get("stats") or {}).get("passes", 0) for r in runs)
                                    tests = sum((r.get("stats") or {}).get("tests", 0) for r in runs)
                                    with print_lock:
                                        print(
                                            f"[worker {worker_idx + 1}] Finished {comp_name}: {passed}/{tests} passed "
                                            f"(attempt {final_payload['attempt']}/{max_attempts})",
                                            flush=True,
                                        )
                                if tmp_cov_hold is not None:
                                    tmp_cov_hold.cleanup()
                            finally:
                                work_q.task_done()

                with concurrent.futures.ThreadPoolExecutor(max_workers=num_workers) as pool:
                    futures = [pool.submit(worker, idx) for idx in range(num_workers)]
                    for fut in concurrent.futures.as_completed(futures):
                        fut.result()

        combined_runs: list[dict] = []
        runner_errors: list[str] = []
        overall_exit = 0
        fe_files: list[Path] = []
        be_snapshots: list[dict] = []
        for comp_name, spec_path in selected:
            comp_dir = checkpoint_dir / comp_name
            res_file = comp_dir / "result.json"
            if not res_file.is_file():
                runner_errors.append(f"{spec_path}: Missing checkpoint result.")
                overall_exit = 1
                continue
            cached = json.loads(res_file.read_text(encoding="utf-8"))
            if cached.get("exit_code", 0) != 0:
                overall_exit = 1
            res_obj = cached.get("result") or {}
            if res_obj.get("error"):
                runner_errors.append(f"{spec_path}: {res_obj['error']}")
            combined_runs.extend(res_obj.get("runs") or [])
            fe_file = comp_dir / "fe-coverage.json"
            if fe_file.is_file():
                fe_files.append(fe_file)
            be_file = comp_dir / "be-coverage.json"
            if be_file.is_file():
                try:
                    be_snapshots.append(json.loads(be_file.read_text(encoding="utf-8")))
                except (OSError, ValueError):
                    pass

        if not args.no_coverage:
            if combined_runs:
                try:
                    coverage["frontend"] = merge_frontend_raw_files(fe_files, report_dir, component_names)
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Frontend: {exc}")
                try:
                    coverage["backend"] = merge_backend_snapshots(be_snapshots, report_dir, component_names)
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Backend: {exc}")
            else:
                coverage["errors"].append("Coverage not collected because no specs ran.")

        combined_result: dict = {"runs": combined_runs}
        if runner_errors:
            combined_result["error"] = "\n".join(runner_errors)
        return combined_result, overall_exit

    try:
        if args.existing_services:
            result, exit_code = run_existing()
        else:
            print(
                f"Starting dedicated services (workers={args.workers}, retries={args.retries}, "
                f"timeout={args.spec_timeout}s, resume={args.resume}). Tests can modify or delete data.",
                flush=True,
            )
            result, exit_code = run_managed_checkpointed()
    except (ServiceError, OSError) as exc:
        previous_error = result.get("error")
        result["error"] = (
            f"{previous_error}\nApplication services: {exc}"
            if previous_error else f"Application services: {exc}"
        )
    report = build_report(specs, result, exit_code, coverage)
    write_reports(report, report_dir)
    return 0 if report["status"] == "passed" else 1
