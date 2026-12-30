"""Frontend (src/frontend) Vitest and V8 coverage runner."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from ..config import (
    COMPONENT_SUITES,
    FRONTEND_ALL_COV_EXCLUDES,
    FRONTEND_ALL_COV_INCLUDES,
    FRONTEND_ALL_TEST_EXCLUDES,
    FRONTEND_DIR,
)
from ..env import check_frontend_preflight, find_vitest_command, run_subprocess, to_posix_path
from ..models import CoverageMetrics, SuiteResult


def run_frontend_suite(
    component: str,
    report_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run frontend Vitest suite (and optional @vitest/coverage-v8 metrics)."""
    suite_name = f"Frontend ({component})"
    cfg = COMPONENT_SUITES.get(component)
    if cfg is not None and not cfg["fe_tests"]:
        return SuiteResult(name=suite_name)

    preflight_err = check_frontend_preflight()
    if preflight_err:
        return SuiteResult(name=suite_name, exit_code=1, runner_error=preflight_err)

    vitest_json_file = report_dir / "frontend-vitest.json"
    cov_dir = report_dir / "frontend-coverage"
    cov_summary_file = cov_dir / "coverage-summary.json"

    if vitest_json_file.exists():
        vitest_json_file.unlink()

    cmd = [
        *find_vitest_command(),
        "run",
        "--reporter=default",
        "--reporter=json",
        f"--outputFile={vitest_json_file}",
    ]
    if cfg is not None:
        cmd.extend(cfg["fe_tests"])
    else:
        for pattern in FRONTEND_ALL_TEST_EXCLUDES:
            cmd.append(f"--exclude={pattern}")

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
        else:
            for pattern in FRONTEND_ALL_COV_INCLUDES:
                cmd.append(f"--coverage.include={pattern}")
            for pattern in FRONTEND_ALL_COV_EXCLUDES:
                cmd.append(f"--coverage.exclude={pattern}")

    env = os.environ.copy()
    env["NO_COLOR"] = "1"
    rc, output, elapsed = run_subprocess(cmd, FRONTEND_DIR, env=env)

    total = passed = failed = skipped = 0
    failed_cases: list[str] = []
    failed_details: dict[str, str] = {}
    runner_error: str | None = None
    ansi_re = re.compile(r"\x1b\[[0-9;]*m")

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
                    case_key = f"{rel_file}::{full_name}"
                    failed_cases.append(case_key)
                    raw_msgs = assertion.get("failureMessages") or []
                    if raw_msgs:
                        cleaned = ansi_re.sub("", str(raw_msgs[0]))
                        non_empty = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
                        if non_empty:
                            summary = non_empty[0]
                            if len(summary) < 80 and len(non_empty) > 1:
                                summary = f"{summary} | {non_empty[1]}"
                            summary = re.sub(r"\s+", " ", summary).strip()
                            if len(summary) > 240:
                                summary = summary[:237] + "..."
                            failed_details[case_key] = summary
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
            html_report=to_posix_path(cov_dir / "index.html"),
            json_report=to_posix_path(cov_summary_file),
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
        failed_details=failed_details,
        coverage=cov_metrics,
    )
