"""Console, Markdown, and JSON reporters for unified test & coverage results."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

from .env import to_posix_path
from .models import SuiteResult


def format_pct(val: float | None, detail: str) -> str:
    """Format a coverage percentage and numerator/denominator detail."""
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
            print(f"    HTML      : {to_posix_path(c.html_report)}")
        print()

    for s in suites:
        if s.runner_error:
            print(f"[RUNNER ERROR] {s.name}: {s.runner_error}")
        if s.failed_cases:
            print(f"Failed / Errored Cases in {s.name} ({len(s.failed_cases)}):")
            for case in s.failed_cases:
                print(f"  - {case}")
                detail = s.failed_details.get(case)
                if detail:
                    print(f"      {detail}")
            print()

    print("Reports saved:")
    print(f"  JSON     : {to_posix_path(report_json)}")
    print(f"  Markdown : {to_posix_path(report_md)}")
    print("=" * 88)


def write_markdown_report(
    path: Path,
    timestamp_iso: str,
    platform_name: str,
    component: str,
    suites: list[SuiteResult],
) -> None:
    """Write a clean Markdown execution and coverage report."""
    lines = [
        f"# UniFlow Automated Unit Test Report (`{component}`)",
        "",
        f"- **Generated:** `{timestamp_iso}`",
        f"- **Platform:** `{platform_name}`",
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
                detail = s.failed_details.get(case)
                if detail:
                    safe_detail = detail.replace("`", "'").replace("\n", " ")
                    lines.append(f"- `{case}`: `{safe_detail}`")
                else:
                    lines.append(f"- `{case}`")
            lines.append("")

    path.write_text("\n".join(lines), encoding="utf-8")


def write_json_report(
    path: Path,
    timestamp_iso: str,
    platform_name: str,
    component: str,
    target: str,
    with_coverage: bool,
    suites: list[SuiteResult],
) -> None:
    """Write unified JSON report with POSIX-normalized coverage paths."""
    serialized_suites = []
    for s in suites:
        item = asdict(s)
        if item.get("coverage"):
            item["coverage"]["html_report"] = to_posix_path(item["coverage"].get("html_report", ""))
            item["coverage"]["json_report"] = to_posix_path(item["coverage"].get("json_report", ""))
        serialized_suites.append(item)

    payload = {
        "generated_at": timestamp_iso,
        "platform": platform_name,
        "component": component,
        "target": target,
        "coverage_enabled": with_coverage,
        "suites": serialized_suites,
    }
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
