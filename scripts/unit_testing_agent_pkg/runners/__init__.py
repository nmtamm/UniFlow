"""Shared Python unittest + coverage.py runner helper."""

from __future__ import annotations

import re
from pathlib import Path

from ..coverage_ast import parse_python_coverage_json
from ..env import build_backend_env, check_backend_preflight, run_subprocess
from ..models import CoverageMetrics, SuiteResult


def parse_unittest_output(output: str) -> tuple[int, int, int, int, list[str]]:
    """Parse Python unittest -v output for counts and failing/errored test names."""
    total = 0
    failed = 0
    errored = 0
    skipped = 0

    ran_match = re.findall(r"Ran\s+(\d+)\s+tests?\s+in\s+[\d.]+s", output)
    if ran_match:
        total = int(ran_match[-1])

    summary_match = re.findall(
        r"^(?:OK|FAILED)\s*(?:\(([^)]+)\))?\s*$", output, flags=re.MULTILINE
    )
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


def execute_python_unittest_suite(
    *,
    suite_name: str,
    work_dir: Path,
    py_exe: str,
    unit_args: list[str],
    source_arg: str,
    include_arg: str | None,
    cov_data_file: Path,
    cov_json_file: Path,
    cov_html_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run a Python unittest suite with optional coverage.py + AST method metrics."""
    preflight_err = check_backend_preflight(py_exe, with_coverage)
    if preflight_err:
        return SuiteResult(name=suite_name, exit_code=1, runner_error=preflight_err)

    env = build_backend_env(work_dir)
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
            f"--source={source_arg}",
            *unit_args,
        ]
    else:
        cmd = [py_exe, *unit_args]

    rc, output, elapsed = run_subprocess(cmd, work_dir, env=env)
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

        j_rc, _, _ = run_subprocess(json_cmd, work_dir, env=env)
        run_subprocess(html_cmd, work_dir, env=env)
        if j_rc == 0:
            cov_metrics = parse_python_coverage_json(cov_json_file, cov_html_dir, work_dir)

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
