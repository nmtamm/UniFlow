"""Build and write system test execution reports."""

from __future__ import annotations

import json
import platform
import sys
from datetime import datetime, timezone
from pathlib import Path


def build_report(specs: list[str], result: dict, exit_code: int, coverage: dict | None = None) -> dict:
    """Detect missing specs and retain Cypress's individual failure details."""
    runs_by_spec = {run["spec"]: run for run in result.get("runs", [])}
    suites = []
    for spec in specs:
        run = runs_by_spec.get(spec)
        if run is None:
            suites.append({"spec": spec, "error": "Spec did not run.", "tests": []})
        else:
            suites.append(run)
            stats = run.get("stats") or {}
            if not stats.get("tests") or not (stats.get("passes", 0) + stats.get("failures", 0)):
                run["error"] = run.get("error") or "Spec ran no tests."
    errors = []
    if result.get("error"):
        errors.append(str(result["error"]))
    if exit_code:
        errors.append(f"Cypress runner exited with code {exit_code}.")
    if coverage:
        errors.extend(f"Coverage: {error}" for error in coverage.get("errors", []))
    unexpected = sorted(set(runs_by_spec) - set(specs))
    if unexpected:
        errors.append(f"Unexpected specs returned by Cypress: {', '.join(unexpected)}")
    failed = bool(errors) or any(
        suite.get("error") or (suite.get("stats") or {}).get("failures", 0)
        for suite in suites
    )
    return {
        "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "platform": platform.system(),
        "status": "failed" if failed else "passed",
        "errors": errors,
        "suites": suites,
        "coverage": coverage or {"enabled": False, "errors": []},
    }


def _format_metric(item: dict | None) -> str:
    if not item or item.get("pct") is None:
        return "N/A"
    return f"{item['pct']:.2f}% ({item['covered']}/{item['total']})"


def write_reports(report: dict, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    json_path = directory / "system-test-report.json"
    md_path = directory / "system-test-report.md"
    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    lines = [
        "# UniFlow Automated System Test Report",
        "",
        f"- Generated: {report['generated_at']}",
        f"- Platform: {report['platform']}",
        f"- Status: {report['status'].upper()}",
        "",
        "| Spec | Tests | Passed | Failed | Pending | Skipped | Status |",
        "| --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for suite in report["suites"]:
        stats = suite.get("stats") or {}
        status = "FAIL" if suite.get("error") or stats.get("failures", 0) else "PASS"
        name = suite["spec"].replace("|", "\\|")
        lines.append(
            f"| {name} | {stats.get('tests', 0)} | {stats.get('passes', 0)} | "
            f"{stats.get('failures', 0)} | {stats.get('pending', 0)} | "
            f"{stats.get('skipped', 0)} | {status} |"
        )
    summary_end = len(lines)
    coverage = report["coverage"]
    if coverage["enabled"]:
        lines.extend([
            "",
            "## System test coverage",
            "",
            "| Target | Scope | Statements | Functions | Branches |",
            "| --- | --- | ---: | ---: | ---: |",
        ])
        for target in ("frontend", "backend"):
            metrics = coverage.get(target)
            if not metrics:
                lines.append(f"| {target.title()} | Overall | N/A | N/A | N/A |")
                continue
            scoped = metrics.get("scoped")
            if scoped:
                lines.append(
                    f"| {target.title()} | Scoped ({scoped['files']} files) | "
                    f"{_format_metric(scoped['statements'])} | "
                    f"{_format_metric(scoped['functions'])} | "
                    f"{_format_metric(scoped['branches'])} |"
                )
            overall = metrics.get("overall") or metrics
            file_count = overall.get("files")
            overall_label = f"Overall ({file_count} files)" if file_count else "Overall"
            lines.append(
                f"| {target.title()} | {overall_label} | "
                f"{_format_metric(overall['statements'])} | "
                f"{_format_metric(overall['functions'])} | "
                f"{_format_metric(overall['branches'])} |"
            )
        lines.extend([
            "",
            "> **Coverage note (PA5 c.3):** Scoped rows measure only the modules owned by the executed E2E spec(s). "
            "Overall rows include all loaded/measured app files (including bot runtimes, mock fallbacks, and untested error branches). "
            "The repository-wide >= 80% Statement/Method/Branch threshold is verified by `scripts/unit_testing_agent.py`. "
            "In E2E specs, live AI flows call real Gemini, while 503 fault-injection probes (`ai-summary`, `extract-task`, `proactive-notification`) "
            "and Discord/Telegram member-lookup callbacks (`add-project`) are intentionally stubbed.",
        ])
        for target in ("frontend", "backend"):
            metrics = coverage.get(target)
            if metrics:
                lines.append(f"\n- **{target.title()} scope:** {metrics['scope']}")
                for label in ("json_report", "html_report"):
                    if metrics.get(label):
                        lines.append(f"  - {label.replace('_', ' ').title()}: `{metrics[label]}`")
    coverage_end = len(lines)
    failures = []
    for suite in report["suites"]:
        if suite.get("error"):
            failures.append(f"- {suite['spec']}: {suite['error']}")
        for test in suite.get("tests", []):
            if test.get("state") == "failed":
                title = " > ".join(test.get("title", []))
                failures.append(f"- {suite['spec']}: {title}\n\n```\n{test.get('error') or 'No error details provided.'}\n```")
    if report["errors"] or failures:
        lines.extend(["", "## Failures and runner errors", ""])
        lines.extend(f"- {error}" for error in report["errors"])
        lines.extend(failures)
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines[:summary_end]))
    if coverage["enabled"]:
        print("\n".join(lines[summary_end:coverage_end]))
    for error in report["errors"]:
        print(f"Runner error: {error}", file=sys.stderr)
    print(f"\nReports: {json_path}\n         {md_path}")
