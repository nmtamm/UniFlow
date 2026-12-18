#!/usr/bin/env python3
"""Automated Unit Testing Agent for UniFlow (CS300_Project).

Runs backend (unittest + coverage.py) and frontend (Vitest + @vitest/coverage-v8)
unit test suites from a single command, computes Statement / Method / Branch
coverage metrics, and emits unified console, JSON, and Markdown reports.
"""

from __future__ import annotations

import argparse
import ast
import json
import os
import re
import shutil
import subprocess
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "src" / "backend"
TELEGRAM_DIR = REPO_ROOT / "src" / "telegram_server"
FRONTEND_DIR = REPO_ROOT / "src" / "frontend"
DEFAULT_REPORT_DIR = REPO_ROOT / "reports" / "unit-tests"

AI_SUMMARY_BE_TESTS = [
    "tests/test_summary_api.py",
    "tests/test_unit_ai_summary.py",
]

AI_SUMMARY_BE_COV_INCLUDE = [
    "app/routers/summary_router.py",
    "app/services/summaries/service.py",
    "app/services/summaries/repository.py",
    "app/error/summary.py",
    "app/schemas/summary.py",
    "app/services/ai/gemini.py",
    "discord_bot/commands/summary.py",
]

AI_SUMMARY_FE_TESTS = [
    "src/features/extraction/SummaryCard.test.tsx",
    "src/features/extraction/CheckpointCarousel.test.tsx",
    "src/features/extraction/useSummaryScreen.test.tsx",
    "src/services/api/summary.test.ts",
]

AI_SUMMARY_FE_COV_INCLUDE = [
    "src/features/extraction/SummaryCard.tsx",
    "src/features/extraction/CheckpointCarousel.tsx",
    "src/features/extraction/useSummaryScreen.ts",
    "src/features/extraction/MarkdownDocument.tsx",
    "src/services/api/summary.ts",
    "src/dto/summary.dto.ts",
]

TASK_BOARD_BE_TESTS = [
    "tests/test_manual_task_api.py",
    "tests/test_manual_task_resources.py",
    "tests/test_organize_api.py",
    "tests/test_organization_repository.py",
    "tests/test_proposal_workflow.py",
    "tests/test_task_review_api.py",
    "tests/test_review_rework_management.py",
    "tests/test_unit_review_rework.py",
    "tests/test_unit_task_board.py",
]

TASK_BOARD_BE_COV_INCLUDE = [
    "app/routers/task_router.py",
    "app/routers/organize_router.py",
    "app/services/tasks/*",
    "app/services/organization/*",
    "app/schemas/task.py",
    "app/schemas/manual_tasks.py",
    "app/schemas/sprint.py",
    "app/error/task.py",
]

TASK_BOARD_FE_TESTS = [
    "src/features/tasks/boardFocus.test.tsx",
    "src/features/tasks/boardWorkflows.test.tsx",
    "src/features/tasks/dnd.test.tsx",
    "src/features/tasks/logic.test.ts",
    "src/features/tasks/manualTaskModal.test.tsx",
    "src/features/tasks/spotlight.test.tsx",
    "src/features/tasks/taskDetail.test.tsx",
    "src/services/api/tasks.test.ts",
]

TASK_BOARD_FE_COV_INCLUDE = [
    "src/features/tasks/**/*.{ts,tsx}",
    "src/services/api/tasks.ts",
]

TASK_BOARD_FE_COV_EXCLUDE = [
    "**/*.test.*",
    "**/*TestUtils*",
    "**/index.ts",
    "src/features/tasks/ExtractedCandidatePanel.tsx",
    "src/features/tasks/ExtractedTaskEditModal.tsx",
]

COMPONENT_SUITES = {
    "ai-summary": {
        "be_tests": AI_SUMMARY_BE_TESTS,
        "be_cov_include": AI_SUMMARY_BE_COV_INCLUDE,
        "fe_tests": AI_SUMMARY_FE_TESTS,
        "fe_cov_include": AI_SUMMARY_FE_COV_INCLUDE,
        "fe_cov_exclude": [],
    },
    "task-board": {
        "be_tests": TASK_BOARD_BE_TESTS,
        "be_cov_include": TASK_BOARD_BE_COV_INCLUDE,
        "fe_tests": TASK_BOARD_FE_TESTS,
        "fe_cov_include": TASK_BOARD_FE_COV_INCLUDE,
        "fe_cov_exclude": TASK_BOARD_FE_COV_EXCLUDE,
    },
}


@dataclass
class CoverageMetrics:
    statement_pct: float | None = None
    statement_detail: str = ""
    method_pct: float | None = None
    method_detail: str = ""
    branch_pct: float | None = None
    branch_detail: str = ""
    html_report: str = ""
    json_report: str = ""


@dataclass
class SuiteResult:
    name: str
    total: int = 0
    passed: int = 0
    failed: int = 0
    errored: int = 0
    skipped: int = 0
    duration_sec: float = 0.0
    exit_code: int = 0
    runner_error: str | None = None
    failed_cases: list[str] = field(default_factory=list)
    coverage: CoverageMetrics | None = None


def find_backend_python() -> str:
    """Resolve the project .venv Python executable if available."""
    candidates = [
        REPO_ROOT / ".venv" / "Scripts" / "python.exe",
        REPO_ROOT / ".venv" / "bin" / "python",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return sys.executable


def find_npx() -> str:
    """Resolve npx executable on Windows or POSIX."""
    return shutil.which("npx.cmd") or shutil.which("npx") or "npx"


def build_backend_env(extra_pythonpath: Path | None = None) -> dict[str, str]:
    """Build subprocess environment with safe dummy DB defaults for unit tests."""
    env = os.environ.copy()
    env.setdefault("SERVER", "localhost")
    env.setdefault("DATABASE", "uniflow_test")
    env.setdefault("UID", "sa")
    env.setdefault("PWD", "test-password")
    env["PYTHONIOENCODING"] = "utf-8"
    if extra_pythonpath is not None:
        existing = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = (
            f"{extra_pythonpath}{os.pathsep}{existing}" if existing else str(extra_pythonpath)
        )
    return env


def run_subprocess(
    cmd: list[str], cwd: Path, env: dict[str, str] | None = None
) -> tuple[int, str, float]:
    """Run a subprocess, capturing combined stdout+stderr and elapsed seconds."""
    start = time.perf_counter()
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    elapsed = time.perf_counter() - start
    return proc.returncode, proc.stdout or "", elapsed


def parse_unittest_output(output: str) -> tuple[int, int, int, int, list[str]]:
    """Parse Python unittest -v output for counts and failing/errored test names."""
    total = 0
    failed = 0
    errored = 0
    skipped = 0

    ran_match = re.findall(r"Ran\s+(\d+)\s+tests?\s+in\s+[\d.]+s", output)
    if ran_match:
        total = int(ran_match[-1])

    summary_match = re.findall(r"^(?:OK|FAILED)\s*(?:\(([^)]+)\))?\s*$", output, flags=re.MULTILINE)
    if summary_match:
        details = summary_match[-1]
        for key, pattern in (
            ("failures", r"failures=(\d+)"),
            ("errors", r"errors=(\d+)"),
            ("skipped", r"skipped=(\d+)"),
        ):
            m = re.search(pattern, details)
            if m:
                val = int(m.group(1))
                if key == "failures":
                    failed = val
                elif key == "errors":
                    errored = val
                elif key == "skipped":
                    skipped = val

    failed_cases = re.findall(r"^(?:FAIL|ERROR):\s+(.+)$", output, flags=re.MULTILINE)
    passed = max(0, total - failed - errored - skipped)
    return total, passed, failed, errored, failed_cases


def _is_protocol_stub(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    """Detect empty Protocol / abstract stub methods whose body is just Pass or Ellipsis."""
    body = list(node.body)
    if (
        body
        and isinstance(body[0], ast.Expr)
        and isinstance(body[0].value, ast.Constant)
        and isinstance(body[0].value.value, str)
    ):
        body = body[1:]
    if not body:
        return True
    if len(body) == 1:
        stmt = body[0]
        if isinstance(stmt, ast.Pass):
            return True
        if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant) and stmt.value.value is ...:
            return True
    return False


def compute_python_method_coverage(cov_json: dict[str, Any], base_dir: Path) -> tuple[int, int, int, int]:
    """Compute (covered_methods, total_methods, covered_non_stub, total_non_stub) using AST."""
    files = cov_json.get("files", {})
    total_methods = 0
    covered_methods = 0
    total_non_stub = 0
    covered_non_stub = 0

    for rel_path, info in files.items():
        file_path = Path(rel_path)
        if not file_path.is_absolute():
            file_path = base_dir / rel_path
        if not file_path.is_file():
            continue
        try:
            tree = ast.parse(file_path.read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue

        executed = set(info.get("executed_lines", []))
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            start_line = node.lineno
            end_line = getattr(node, "end_lineno", start_line) or start_line
            is_cov = any(line in executed for line in range(start_line, end_line + 1))
            total_methods += 1
            if is_cov:
                covered_methods += 1
            if not _is_protocol_stub(node):
                total_non_stub += 1
                if is_cov:
                    covered_non_stub += 1

    return covered_methods, total_methods, covered_non_stub, total_non_stub


def run_backend_suite(
    component: str,
    py_exe: str,
    report_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run backend unittest suite (and optional coverage.py branch/statement/method metrics)."""
    suite_name = f"Backend ({component})"
    env = build_backend_env(BACKEND_DIR)

    cfg = COMPONENT_SUITES.get(component)
    if cfg is not None:
        unit_args = ["-m", "unittest", *cfg["be_tests"], "-v"]
        include_arg = ",".join(cfg["be_cov_include"])
    else:
        unit_args = ["-m", "unittest", "discover", "-s", "tests", "-v"]
        include_arg = None

    cov_data_file = report_dir / ".coverage.be"
    cov_json_file = report_dir / "backend-coverage.json"
    cov_html_dir = report_dir / "backend-htmlcov"

    if with_coverage:
        if cov_data_file.exists():
            cov_data_file.unlink()
        cmd = [
            py_exe,
            "-m",
            "coverage",
            "run",
            f"--data-file={cov_data_file}",
            "--branch",
            "--source=app,discord_bot",
            *unit_args,
        ]
    else:
        cmd = [py_exe, *unit_args]

    rc, output, elapsed = run_subprocess(cmd, BACKEND_DIR, env=env)
    total, passed, failed, errored, failed_cases = parse_unittest_output(output)
    skipped = max(0, total - passed - failed - errored)

    runner_error = None
    if total == 0 and rc != 0:
        runner_error = output.strip()[-500:] if output.strip() else f"Exited with code {rc}"

    cov_metrics: CoverageMetrics | None = None
    if with_coverage and cov_data_file.exists():
        json_cmd = [
            py_exe,
            "-m",
            "coverage",
            "json",
            f"--data-file={cov_data_file}",
            "-o",
            str(cov_json_file),
        ]
        html_cmd = [
            py_exe,
            "-m",
            "coverage",
            "html",
            f"--data-file={cov_data_file}",
            "-d",
            str(cov_html_dir),
        ]
        if include_arg:
            json_cmd.append(f"--include={include_arg}")
            html_cmd.append(f"--include={include_arg}")

        j_rc, _, _ = run_subprocess(json_cmd, BACKEND_DIR, env=env)
        run_subprocess(html_cmd, BACKEND_DIR, env=env)

        if j_rc == 0 and cov_json_file.is_file():
            cov_data = json.loads(cov_json_file.read_text(encoding="utf-8"))
            totals = cov_data.get("totals", {})
            stmts = int(totals.get("num_statements", 0))
            cov_stmts = int(totals.get("covered_lines", 0))
            stmt_pct = round(float(totals.get("percent_statements_covered", totals.get("percent_covered", 0.0))), 2)

            branches = int(totals.get("num_branches", 0))
            cov_branches = int(totals.get("covered_branches", 0))
            branch_pct = round((cov_branches / branches) * 100.0, 2) if branches > 0 else None

            cov_m, tot_m, cov_ns, tot_ns = compute_python_method_coverage(cov_data, BACKEND_DIR)
            method_pct = round((cov_m / tot_m) * 100.0, 2) if tot_m > 0 else None
            method_detail = f"{cov_m}/{tot_m}"
            if tot_ns != tot_m and tot_ns > 0:
                ns_pct = round((cov_ns / tot_ns) * 100.0, 2)
                method_detail += f" ({cov_ns}/{tot_ns} = {ns_pct:.2f}% excl. Protocol stubs)"

            cov_metrics = CoverageMetrics(
                statement_pct=stmt_pct,
                statement_detail=f"{cov_stmts}/{stmts}",
                method_pct=method_pct,
                method_detail=method_detail,
                branch_pct=branch_pct,
                branch_detail=f"{cov_branches}/{branches}" if branches > 0 else "N/A",
                html_report=str(cov_html_dir / "index.html"),
                json_report=str(cov_json_file),
            )

    return SuiteResult(
        name=suite_name,
        total=total,
        passed=passed,
        failed=failed,
        errored=errored,
        skipped=skipped,
        duration_sec=round(elapsed, 2),
        exit_code=rc,
        runner_error=runner_error,
        failed_cases=failed_cases,
        coverage=cov_metrics,
    )


def run_telegram_suite(py_exe: str) -> SuiteResult:
    """Run telegram_server unit tests (used in --all mode)."""
    env = build_backend_env(TELEGRAM_DIR)
    cmd = [py_exe, "-m", "unittest", "discover", "-s", "tests", "-v"]
    rc, output, elapsed = run_subprocess(cmd, TELEGRAM_DIR, env=env)
    total, passed, failed, errored, failed_cases = parse_unittest_output(output)
    skipped = max(0, total - passed - failed - errored)
    runner_error = None
    if total == 0 and rc != 0:
        runner_error = output.strip()[-500:] if output.strip() else f"Exited with code {rc}"
    return SuiteResult(
        name="Telegram Server (all)",
        total=total,
        passed=passed,
        failed=failed,
        errored=errored,
        skipped=skipped,
        duration_sec=round(elapsed, 2),
        exit_code=rc,
        runner_error=runner_error,
        failed_cases=failed_cases,
    )


def run_frontend_suite(
    component: str,
    npx_exe: str,
    report_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run frontend Vitest suite (and optional @vitest/coverage-v8 metrics)."""
    suite_name = f"Frontend ({component})"
    vitest_json_file = report_dir / "frontend-vitest.json"
    cov_dir = report_dir / "frontend-coverage"
    cov_summary_file = cov_dir / "coverage-summary.json"

    if vitest_json_file.exists():
        vitest_json_file.unlink()

    cmd = [
        npx_exe,
        "vitest",
        "run",
        "--reporter=default",
        "--reporter=json",
        f"--outputFile={vitest_json_file}",
    ]
    cfg = COMPONENT_SUITES.get(component)
    if cfg is not None:
        cmd.extend(cfg["fe_tests"])

    if with_coverage:
        cmd.extend(
            [
                "--coverage",
                "--coverage.provider=v8",
                "--coverage.reportOnFailure",
                "--coverage.reporter=json-summary",
                "--coverage.reporter=html",
                f"--coverage.reportsDirectory={cov_dir}",
            ]
        )
        if cfg is not None:
            for pattern in cfg["fe_cov_include"]:
                cmd.append(f"--coverage.include={pattern}")
            for pattern in cfg["fe_cov_exclude"]:
                cmd.append(f"--coverage.exclude={pattern}")

    env = os.environ.copy()
    env["NO_COLOR"] = "1"
    rc, output, elapsed = run_subprocess(cmd, FRONTEND_DIR, env=env)

    total = passed = failed = skipped = 0
    failed_cases: list[str] = []
    runner_error: str | None = None

    if vitest_json_file.is_file():
        vdata = json.loads(vitest_json_file.read_text(encoding="utf-8"))
        total = int(vdata.get("numTotalTests", 0))
        passed = int(vdata.get("numPassedTests", 0))
        failed = int(vdata.get("numFailedTests", 0))
        skipped = int(vdata.get("numPendingTests", 0)) + int(vdata.get("numTodoTests", 0))
        for suite in vdata.get("testResults", []):
            rel_file = Path(suite.get("name", "")).name
            for assertion in suite.get("assertionResults", []):
                if assertion.get("status") == "failed":
                    full_name = assertion.get("fullName") or assertion.get("title") or "unknown"
                    failed_cases.append(f"{rel_file}::{full_name}")
    elif rc != 0:
        runner_error = output.strip()[-500:] if output.strip() else f"Exited with code {rc}"

    cov_metrics: CoverageMetrics | None = None
    if with_coverage and cov_summary_file.is_file():
        cdata = json.loads(cov_summary_file.read_text(encoding="utf-8"))
        tot = cdata.get("total", {})
        stmts = tot.get("statements", {})
        funcs = tot.get("functions", {})
        branches = tot.get("branches", {})
        cov_metrics = CoverageMetrics(
            statement_pct=round(float(stmts.get("pct", 0.0)), 2),
            statement_detail=f"{stmts.get('covered', 0)}/{stmts.get('total', 0)}",
            method_pct=round(float(funcs.get("pct", 0.0)), 2),
            method_detail=f"{funcs.get('covered', 0)}/{funcs.get('total', 0)}",
            branch_pct=round(float(branches.get("pct", 0.0)), 2),
            branch_detail=f"{branches.get('covered', 0)}/{branches.get('total', 0)}",
            html_report=str(cov_dir / "index.html"),
            json_report=str(cov_summary_file),
        )

    return SuiteResult(
        name=suite_name,
        total=total,
        passed=passed,
        failed=failed,
        errored=0,
        skipped=skipped,
        duration_sec=round(elapsed, 2),
        exit_code=rc,
        runner_error=runner_error,
        failed_cases=failed_cases,
        coverage=cov_metrics,
    )


def format_pct(val: float | None, detail: str) -> str:
    if val is None:
        return "N/A"
    return f"{val:.2f}% ({detail})" if detail else f"{val:.2f}%"


def print_console_summary(
    component: str,
    suites: list[SuiteResult],
    report_json: Path,
    report_md: Path,
) -> None:
    """Print an ASCII-safe unified test and coverage summary."""
    print("=" * 88)
    print(f"UniFlow Automated Unit Testing Agent | scope={component}")
    print("=" * 88)
    print(f"{'Suite':<26} {'Total':>6} {'Pass':>6} {'Fail':>6} {'Err':>5} {'Skip':>5} {'Time':>7} {'State':>8}")
    print("-" * 88)
    tot_all = pass_all = fail_all = err_all = skip_all = 0
    for s in suites:
        tot_all += s.total
        pass_all += s.passed
        fail_all += s.failed
        err_all += s.errored
        skip_all += s.skipped
        ok = (s.failed + s.errored == 0) and (s.runner_error is None) and (s.exit_code == 0)
        state = "[PASS]" if ok else "[FAIL]"
        print(
            f"{s.name:<26} {s.total:>6} {s.passed:>6} {s.failed:>6} {s.errored:>5} {s.skipped:>5} {s.duration_sec:>6.2f}s {state:>8}"
        )
    print("-" * 88)
    overall_ok = (fail_all + err_all == 0) and all(s.runner_error is None and s.exit_code == 0 for s in suites)
    print(
        f"{'TOTAL':<26} {tot_all:>6} {pass_all:>6} {fail_all:>6} {err_all:>5} {skip_all:>5} {'':>7} {'[PASS]' if overall_ok else '[FAIL]':>8}"
    )
    print()

    cov_suites = [s for s in suites if s.coverage is not None]
    if cov_suites:
        print("Code Coverage Summary (PA5 Target: Statement >= 80.00%):")
        print("-" * 88)
        for s in cov_suites:
            c = s.coverage
            assert c is not None
            stmt_ok = "[PASS >=80%]" if (c.statement_pct or 0.0) >= 80.0 else "[BELOW 80%]"
            print(f"  {s.name}:")
            print(f"    Statement : {format_pct(c.statement_pct, c.statement_detail)} {stmt_ok}")
            print(f"    Method    : {format_pct(c.method_pct, c.method_detail)}")
            print(f"    Branch    : {format_pct(c.branch_pct, c.branch_detail)}")
            print(f"    HTML      : {c.html_report}")
        print()

    for s in suites:
        if s.runner_error:
            print(f"[RUNNER ERROR] {s.name}: {s.runner_error}")
        if s.failed_cases:
            print(f"Failed / Errored Cases in {s.name} ({len(s.failed_cases)}):")
            for case in s.failed_cases:
                print(f"  - {case}")
            print()

    print(f"Reports saved:")
    print(f"  JSON     : {report_json}")
    print(f"  Markdown : {report_md}")
    print("=" * 88)


def write_markdown_report(
    path: Path,
    timestamp_iso: str,
    component: str,
    suites: list[SuiteResult],
) -> None:
    """Write a clean Markdown execution and coverage report."""
    lines = [
        f"# UniFlow Automated Unit Test Report (`{component}`)",
        "",
        f"- **Generated:** `{timestamp_iso}`",
        "",
        "## Test Execution Summary",
        "",
        "| Suite | Total | Passed | Failed | Errored | Skipped | Duration (s) | Status |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |",
    ]
    for s in suites:
        ok = (s.failed + s.errored == 0) and (s.runner_error is None) and (s.exit_code == 0)
        lines.append(
            f"| {s.name} | {s.total} | {s.passed} | {s.failed} | {s.errored} | {s.skipped} | {s.duration_sec:.2f} | {'PASS' if ok else 'FAIL'} |"
        )

    cov_suites = [s for s in suites if s.coverage is not None]
    if cov_suites:
        lines.extend(
            [
                "",
                "## Code Coverage Summary (PA5 Target: >= 80% Statement)",
                "",
                "| Suite | Statement | Method / Function | Branch | Target (>= 80%) |",
                "| --- | --- | --- | --- | :---: |",
            ]
        )
        for s in cov_suites:
            c = s.coverage
            assert c is not None
            target = "PASS" if (c.statement_pct or 0.0) >= 80.0 else "FAIL"
            lines.append(
                f"| {s.name} | {format_pct(c.statement_pct, c.statement_detail)} | {format_pct(c.method_pct, c.method_detail)} | {format_pct(c.branch_pct, c.branch_detail)} | {target} |"
            )

    failed_any = [s for s in suites if s.failed_cases or s.runner_error]
    if failed_any:
        lines.extend(["", "## Failed / Errored Test Cases", ""])
        for s in failed_any:
            lines.append(f"### {s.name}")
            if s.runner_error:
                lines.append(f"- Runner error: `{s.runner_error}`")
            for case in s.failed_cases:
                lines.append(f"- `{case}`")
            lines.append("")

    path.write_text("\n".join(lines), encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="UniFlow Automated Unit Testing Agent (Backend + Frontend + Coverage)."
    )
    parser.add_argument(
        "--component",
        choices=["ai-summary", "task-board", "all"],
        default="ai-summary",
        help="Component scope to test (default: ai-summary).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Shorthand for --component all (runs all backend, telegram, and frontend unit tests).",
    )
    parser.add_argument(
        "--target",
        choices=["both", "backend", "frontend"],
        default="both",
        help="Which stack to run (default: both).",
    )
    parser.add_argument(
        "--no-coverage",
        action="store_true",
        help="Skip coverage collection for faster test-only runs.",
    )
    parser.add_argument(
        "--report-dir",
        type=Path,
        default=DEFAULT_REPORT_DIR,
        help=f"Directory for JSON/Markdown/HTML reports (default: {DEFAULT_REPORT_DIR}).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    component = "all" if args.all else args.component
    with_coverage = not args.no_coverage
    report_dir = args.report_dir.resolve()
    report_dir.mkdir(parents=True, exist_ok=True)

    py_exe = find_backend_python()
    npx_exe = find_npx()

    suites: list[SuiteResult] = []
    if args.target in ("both", "backend"):
        suites.append(run_backend_suite(component, py_exe, report_dir, with_coverage))
        if component == "all" and TELEGRAM_DIR.is_dir():
            suites.append(run_telegram_suite(py_exe))

    if args.target in ("both", "frontend"):
        suites.append(run_frontend_suite(component, npx_exe, report_dir, with_coverage))

    timestamp_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    report_json = report_dir / "unit-test-report.json"
    report_md = report_dir / "unit-test-report.md"

    payload = {
        "generated_at": timestamp_iso,
        "component": component,
        "target": args.target,
        "coverage_enabled": with_coverage,
        "suites": [asdict(s) for s in suites],
    }
    report_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    write_markdown_report(report_md, timestamp_iso, component, suites)
    print_console_summary(component, suites, report_json, report_md)

    has_failures = any(
        s.failed > 0 or s.errored > 0 or s.runner_error is not None or s.exit_code != 0
        for s in suites
    )
    return 1 if has_failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
