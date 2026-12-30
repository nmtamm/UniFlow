"""Run Cypress system tests and produce a consolidated report."""

from __future__ import annotations

import argparse
import atexit
import concurrent.futures
from contextlib import nullcontext
import json
import queue
import shutil
import signal
import sys
import tempfile
import threading
from pathlib import Path

from .config import (
    DEFAULT_REPORT_DIR,
    DEFAULT_SPEC_WEIGHT,
    SPEC_ESTIMATED_SECONDS,
    TESTS_DIR,
    assign_shard,
    load_spec_timings,
    sort_specs_by_weight,
)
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
from .runner import discover_specs, kill_active_processes, run_specs
from .services import (
    ServiceError,
    WorkerServiceSession,
    build_frontend_template,
    cleanup_active_containers,
    cleanup_active_isolated_dbs,
    isolated_worker_database,
    mock_external_services,
)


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
    parser.add_argument(
        "--test-retries",
        type=int,
        default=1,
        help="Cypress per-test retries in run mode (default: 1; 0 to disable).",
    )
    parser.add_argument(
        "--retry-backoff",
        type=float,
        default=3.0,
        help="Seconds to wait before retrying a crashed/timed-out spec (default: 3.0).",
    )
    parser.add_argument("--spec-timeout", type=int, default=600, help="Per-spec timeout in seconds (default: 600).")
    parser.add_argument(
        "--stall-timeout",
        type=int,
        default=180,
        help="Kill and retry a spec after this many seconds with no output (default: 180; 0 to disable).",
    )
    parser.add_argument("--resume", action="store_true", help="Resume from saved passed checkpoints in <report-dir>/.checkpoint.")
    parser.add_argument(
        "--rerun-failed",
        action="store_true",
        help="Reuse passed checkpoints and re-run only failed or incomplete specs.",
    )
    parser.add_argument("--shard", default=None, help="Run 1-indexed shard K/N (e.g. 1/4).")
    parser.add_argument(
        "--timings-file",
        type=Path,
        default=None,
        help="Optional JSON map of component -> seconds (e.g. spec-timings.json) for dynamic shard balancing.",
    )
    parser.add_argument(
        "--isolate-db",
        action="store_true",
        help="Give each worker an isolated SQL Server database (UniFlowDB_wN_...) on local-mssql and drop it on exit.",
    )
    parser.add_argument(
        "--mock-external",
        action="store_true",
        help="Run a deterministic local stub server for Gemini AI, Backblaze B2/S3, and Discord AI messages.",
    )
    parser.add_argument(
        "--merge-reports",
        nargs="+",
        type=Path,
        default=None,
        help="Merge shard report/checkpoint directories into --report-dir without running Cypress.",
    )
    parser.add_argument("--report-dir", type=Path, default=DEFAULT_REPORT_DIR, help="Output directory for reports.")
    return parser.parse_args(argv)


def _parse_shard(shard_str: str) -> tuple[int, int]:
    parts = shard_str.strip().split("/")
    if len(parts) != 2:
        raise ValueError(f"Invalid --shard {shard_str!r}; expected K/N (e.g. 1/4).")
    try:
        idx = int(parts[0])
        total = int(parts[1])
    except ValueError as exc:
        raise ValueError(f"Invalid --shard {shard_str!r}; K and N must be integers.") from exc
    if total < 1 or not 1 <= idx <= total:
        raise ValueError(f"Invalid --shard {shard_str!r}; require 1 <= K <= N and N >= 1.")
    return idx, total


def _needs_retry(run_result: dict) -> bool:
    if run_result.get("timed_out") or run_result.get("error"):
        return True
    runs = run_result.get("runs") or []
    if not runs:
        return True
    return any(bool(r.get("error")) for r in runs)


def _is_checkpoint_passed(cached: dict) -> bool:
    if not cached.get("completed"):
        return False
    if cached.get("exit_code", 1) != 0:
        return False
    res_obj = cached.get("result") or {}
    if _needs_retry(res_obj):
        return False
    runs = res_obj.get("runs") or []
    return all((r.get("stats") or {}).get("failures", 0) == 0 for r in runs)


def _write_checkpoint(comp_dir: Path, payload: dict, fe_raw: Path | None, be_snap: dict | None) -> None:
    comp_dir.mkdir(parents=True, exist_ok=True)
    if fe_raw and fe_raw.is_file():
        shutil.copy2(fe_raw, comp_dir / "fe-coverage.json")
    if be_snap is not None:
        (comp_dir / "be-coverage.json").write_text(json.dumps(be_snap), encoding="utf-8")
    tmp_res = comp_dir / "result.json.tmp"
    tmp_res.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp_res.replace(comp_dir / "result.json")


def _collect_from_checkpoint_dir(
    checkpoint_dir: Path,
    selected: list[tuple[str, str]],
    coverage: dict,
    no_coverage: bool,
    report_dir: Path,
    extra_errors: list[str] | None = None,
) -> tuple[dict, int]:
    component_names = [name for name, _ in selected]
    combined_runs: list[dict] = []
    runner_errors: list[str] = list(extra_errors or [])
    overall_exit = 1 if runner_errors else 0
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

    if not no_coverage:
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


def _merge_shard_reports(
    source_paths: list[Path],
    selected: list[tuple[str, str]],
    report_dir: Path,
    no_coverage: bool,
) -> tuple[dict, int, dict]:
    target_checkpoint = report_dir / ".checkpoint"
    target_checkpoint.mkdir(parents=True, exist_ok=True)
    coverage = {"enabled": not no_coverage, "frontend": None, "backend": None, "errors": []}

    for raw_path in source_paths:
        src = raw_path.resolve()
        if not src.exists():
            continue
        ckpt_root = src / ".checkpoint" if (src / ".checkpoint").is_dir() else src
        for comp_dir in ckpt_root.iterdir():
            if not comp_dir.is_dir():
                continue
            res_file = comp_dir / "result.json"
            if not res_file.is_file():
                continue
            dest_dir = target_checkpoint / comp_dir.name
            if dest_dir.resolve() != comp_dir.resolve():
                dest_dir.mkdir(parents=True, exist_ok=True)
                for fname in ("result.json", "fe-coverage.json", "be-coverage.json"):
                    src_file = comp_dir / fname
                    if src_file.is_file():
                        shutil.copy2(src_file, dest_dir / fname)

    result, exit_code = _collect_from_checkpoint_dir(
        target_checkpoint, selected, coverage, no_coverage, report_dir
    )
    return result, exit_code, coverage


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
    if not selected:
        print(f"No Cypress specs found in {TESTS_DIR}.", file=sys.stderr)
        return 1
    if any("," in spec for _, spec in selected):
        print("Cypress spec paths cannot contain commas.", file=sys.stderr)
        return 1

    if args.shard and args.merge_reports:
        print("--shard and --merge-reports cannot be used together.", file=sys.stderr)
        return 2
    if args.existing_services and args.isolate_db:
        print("--isolate-db cannot be used with --existing-services.", file=sys.stderr)
        return 2
    if args.existing_services and args.mock_external:
        print("--mock-external cannot be used with --existing-services.", file=sys.stderr)
        return 2
    if args.workers < 1:
        print("--workers must be >= 1.", file=sys.stderr)
        return 2
    if args.retries < 0:
        print("--retries must be >= 0.", file=sys.stderr)
        return 2
    if args.test_retries < 0:
        print("--test-retries must be >= 0.", file=sys.stderr)
        return 2
    if args.retry_backoff < 0:
        print("--retry-backoff must be >= 0.", file=sys.stderr)
        return 2
    if args.spec_timeout < 30:
        print("--spec-timeout must be >= 30.", file=sys.stderr)
        return 2
    if args.stall_timeout < 0:
        print("--stall-timeout must be >= 0.", file=sys.stderr)
        return 2

    dynamic_weights = load_spec_timings(args.timings_file)
    shard_idx = 0
    shard_total = 0
    if args.shard:
        try:
            shard_idx, shard_total = _parse_shard(args.shard)
            selected = assign_shard(selected, shard_idx, shard_total, weights=dynamic_weights)
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 2

    report_dir = args.report_dir.resolve()
    if args.merge_reports:
        specs = [spec for _, spec in selected]
        result, exit_code, coverage = _merge_shard_reports(
            args.merge_reports, selected, report_dir, args.no_coverage
        )
        report = build_report(specs, result, exit_code, coverage)
        write_reports(report, report_dir)
        return 0 if report["status"] == "passed" else 1

    if args.shard:
        est_total = sum(
            dynamic_weights.get(name, SPEC_ESTIMATED_SECONDS.get(name, DEFAULT_SPEC_WEIGHT))
            for name, _ in selected
        )
        print(
            f"Shard {shard_idx}/{shard_total}: {len(selected)} spec(s) [est. ~{est_total:.0f}s]: "
            + ", ".join(name for name, _ in selected),
            flush=True,
        )

    component_names = [name for name, _ in selected]
    specs = [spec for _, spec in selected]
    coverage = {"enabled": not args.no_coverage, "frontend": None, "backend": None, "errors": []}
    result: dict = {}
    exit_code = 0

    stop_event = threading.Event()
    interrupted_code: list[int] = []

    def _emergency_cleanup() -> None:
        kill_active_processes()
        cleanup_active_containers()
        cleanup_active_isolated_dbs()

    atexit.register(_emergency_cleanup)

    def _handle_signal(signum: int, _frame) -> None:
        stop_event.set()
        _emergency_cleanup()
        code = 130 if signum == signal.SIGINT else 143
        if not interrupted_code:
            interrupted_code.append(code)
        raise SystemExit(code)

    prev_sigint = None
    prev_sigterm = None
    is_main_thread = threading.current_thread() is threading.main_thread()
    if is_main_thread:
        prev_sigint = signal.signal(signal.SIGINT, _handle_signal)
        if hasattr(signal, "SIGTERM"):
            prev_sigterm = signal.signal(signal.SIGTERM, _handle_signal)

    def run_existing() -> tuple[dict, int]:
        base_env = {"CYPRESS_TEST_RETRIES": str(args.test_retries)}
        if args.no_coverage:
            return run_specs(specs, args.browser, base_env, timeout_seconds=args.spec_timeout * len(specs))
        try:
            container, process = prepare_backend(None)
        except CoverageError as exc:
            coverage["errors"].append(f"Backend preflight: {exc}")
            return {}, 0
        with tempfile.TemporaryDirectory(prefix="uniflow-system-coverage-") as tmp:
            raw_dir = Path(tmp) / "raw"
            frontend_dir = Path(tmp) / "frontend"
            run_env = {
                **base_env,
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

    def run_managed_checkpointed() -> tuple[dict, int]:
        checkpoint_dir = report_dir / ".checkpoint"
        reuse_checkpoints = args.resume or args.rerun_failed
        if not reuse_checkpoints and checkpoint_dir.exists():
            shutil.rmtree(checkpoint_dir, ignore_errors=True)
        checkpoint_dir.mkdir(parents=True, exist_ok=True)
        logs_dir = report_dir / "logs"
        logs_dir.mkdir(parents=True, exist_ok=True)

        print_lock = threading.Lock()
        pending: list[tuple[str, str]] = []
        for comp_name, spec_path in selected:
            res_file = checkpoint_dir / comp_name / "result.json"
            if reuse_checkpoints and res_file.is_file():
                try:
                    cached = json.loads(res_file.read_text(encoding="utf-8"))
                    if _is_checkpoint_passed(cached):
                        with print_lock:
                            print(f"[resume] Skipping checkpointed component: {comp_name}", flush=True)
                        continue
                except (OSError, ValueError):
                    pass
            pending.append((comp_name, spec_path))

        pending = sort_specs_by_weight(pending, weights=dynamic_weights)
        worker_errors: list[str] = []
        worker_err_lock = threading.Lock()

        if pending:
            work_q: queue.Queue[tuple[str, str]] = queue.Queue()
            for item in pending:
                work_q.put(item)
            num_workers = min(args.workers, len(pending))
            mock_ctx = mock_external_services() if args.mock_external else nullcontext((None, None))
            with mock_ctx as (mock_env, mock_ip), build_frontend_template(not args.no_coverage) as fe_template:
                def worker(worker_idx: int) -> None:
                    try:
                        db_ctx = isolated_worker_database(worker_idx) if args.isolate_db else nullcontext(None)
                        with db_ctx as worker_db, WorkerServiceSession(
                            not args.no_coverage,
                            frontend_template=fe_template,
                            database_name=worker_db,
                            extra_backend_env=mock_env,
                            mock_external_ip=mock_ip,
                        ) as session:
                            backend_info: tuple[str, dict] | None = None
                            if not args.no_coverage:
                                backend_info = prepare_backend(session.service_env.get("BACKEND_CONTAINER"))
                            while not stop_event.is_set():
                                try:
                                    comp_name, spec_path = work_q.get_nowait()
                                except queue.Empty:
                                    return
                                try:
                                    if not session.is_healthy():
                                        with print_lock:
                                            print(
                                                f"[worker {worker_idx + 1}] Backend unhealthy before {comp_name}; recycling service...",
                                                flush=True,
                                            )
                                        session.recycle()
                                        if not args.no_coverage:
                                            backend_info = prepare_backend(session.service_env.get("BACKEND_CONTAINER"))

                                    max_attempts = args.retries + 1
                                    final_payload = None
                                    final_fe_raw: Path | None = None
                                    final_be_snap: dict | None = None
                                    tmp_cov_hold = None
                                    line_prefix = f"[{comp_name}] " if num_workers > 1 else ""
                                    spec_log = logs_dir / f"{comp_name}.log"
                                    for attempt in range(1, max_attempts + 1):
                                        if stop_event.is_set():
                                            break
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
                                        base_service_env = {
                                            **session.service_env,
                                            "CYPRESS_TEST_RETRIES": str(args.test_retries),
                                        }
                                        if args.no_coverage:
                                            run_result, run_exit = run_specs(
                                                [spec_path],
                                                args.browser,
                                                base_service_env,
                                                timeout_seconds=args.spec_timeout,
                                                stall_timeout_seconds=args.stall_timeout or None,
                                                log_file=spec_log,
                                                line_prefix=line_prefix,
                                                output_lock=print_lock,
                                            )
                                        else:
                                            tmp_cov_hold = tempfile.TemporaryDirectory(prefix=f"uniflow-cov-{comp_name}-")
                                            raw_dir = Path(tmp_cov_hold.name) / "raw"
                                            frontend_dir = Path(tmp_cov_hold.name) / "frontend"
                                            run_env = {
                                                **base_service_env,
                                                "UNIFLOW_COVERAGE_RAW_DIR": str(raw_dir),
                                                "UNIFLOW_COVERAGE_REPORT_DIR": str(frontend_dir),
                                            }
                                            run_result, run_exit = run_specs(
                                                [spec_path],
                                                args.browser,
                                                run_env,
                                                timeout_seconds=args.spec_timeout,
                                                stall_timeout_seconds=args.stall_timeout or None,
                                                log_file=spec_log,
                                                line_prefix=line_prefix,
                                                output_lock=print_lock,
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
                                        if args.retry_backoff > 0:
                                            stop_event.wait(args.retry_backoff)
                                        if stop_event.is_set():
                                            break
                                        if run_result.get("timed_out") or not session.is_healthy():
                                            with print_lock:
                                                print(
                                                    f"[worker {worker_idx + 1}] Recycling backend container before retry...",
                                                    flush=True,
                                                )
                                            session.recycle()
                                            if not args.no_coverage:
                                                backend_info = prepare_backend(session.service_env.get("BACKEND_CONTAINER"))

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
                    except Exception as exc:
                        with worker_err_lock:
                            worker_errors.append(f"Worker {worker_idx + 1} failed: {exc}")

                with concurrent.futures.ThreadPoolExecutor(max_workers=num_workers) as pool:
                    futures = [pool.submit(worker, idx) for idx in range(num_workers)]
                    for fut in concurrent.futures.as_completed(futures):
                        fut.result()

        return _collect_from_checkpoint_dir(
            checkpoint_dir,
            selected,
            coverage,
            args.no_coverage,
            report_dir,
            extra_errors=worker_errors,
        )

    try:
        if args.existing_services:
            result, exit_code = run_existing()
        else:
            print(
                f"Starting dedicated services (workers={args.workers}, retries={args.retries}, "
                f"test_retries={args.test_retries}, timeout={args.spec_timeout}s, "
                f"isolate_db={args.isolate_db}, mock_external={args.mock_external}, "
                f"resume={args.resume or args.rerun_failed}). "
                "Tests can modify or delete data.",
                flush=True,
            )
            result, exit_code = run_managed_checkpointed()
    except (ServiceError, OSError) as exc:
        previous_error = result.get("error")
        result["error"] = (
            f"{previous_error}\nApplication services: {exc}"
            if previous_error else f"Application services: {exc}"
        )
    finally:
        if is_main_thread:
            if prev_sigint is not None:
                signal.signal(signal.SIGINT, prev_sigint)
            if prev_sigterm is not None and hasattr(signal, "SIGTERM"):
                signal.signal(signal.SIGTERM, prev_sigterm)
        atexit.unregister(_emergency_cleanup)

    report = build_report(specs, result, exit_code, coverage)
    write_reports(report, report_dir)
    return 0 if report["status"] == "passed" else 1
