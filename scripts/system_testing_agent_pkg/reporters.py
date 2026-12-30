"""Build and write system test execution reports."""

from __future__ import annotations

import json
import platform
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path


def _format_duration(ms: float | int | None) -> str:
    if not ms or ms <= 0:
        return "-"
    secs = ms / 1000.0
    if secs < 60:
        return f"{secs:.1f}s"
    mins = int(secs // 60)
    rem = int(round(secs % 60))
    if rem == 60:
        mins += 1
        rem = 0
    return f"{mins}m {rem:02d}s"


def build_report(specs: list[str], result: dict, exit_code: int, coverage: dict | None = None) -> dict:
    """Detect missing specs and retain Cypress's individual failure details."""
    runs_by_spec = {run["spec"]: run for run in result.get("runs", [])}
    suites = []
    flaky_tests = []
    summary = {
        "specs_total": len(specs),
        "specs_passed": 0,
        "specs_failed": 0,
        "tests": 0,
        "passes": 0,
        "failures": 0,
        "pending": 0,
        "skipped": 0,
        "flaky": 0,
        "duration_ms": 0,
    }
    for spec in specs:
        run = runs_by_spec.get(spec)
        if run is None:
            suites.append({"spec": spec, "error": "Spec did not run.", "tests": []})
            summary["specs_failed"] += 1
        else:
            suites.append(run)
            stats = run.get("stats") or {}
            if not stats.get("tests") or not (stats.get("passes", 0) + stats.get("failures", 0)):
                run["error"] = run.get("error") or "Spec ran no tests."
            suite_failed = bool(run.get("error") or stats.get("failures", 0))
            if suite_failed:
                summary["specs_failed"] += 1
            else:
                summary["specs_passed"] += 1
            summary["tests"] += int(stats.get("tests", 0) or 0)
            summary["passes"] += int(stats.get("passes", 0) or 0)
            summary["failures"] += int(stats.get("failures", 0) or 0)
            summary["pending"] += int(stats.get("pending", 0) or 0)
            summary["skipped"] += int(stats.get("skipped", 0) or 0)
            summary["duration_ms"] += int(stats.get("duration", 0) or 0)
            for test in run.get("tests") or []:
                if test.get("flaky") is True:
                    summary["flaky"] += 1
                    flaky_tests.append({
                        "spec": spec,
                        "title": " > ".join(test.get("title") or []),
                        "attempts": int(test.get("attempts") or 2),
                    })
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
        "summary": summary,
        "flaky_tests": flaky_tests,
        "errors": errors,
        "suites": suites,
        "coverage": coverage or {"enabled": False, "errors": []},
    }


def _format_metric(item: dict | None) -> str:
    if not item or item.get("pct") is None:
        return "N/A"
    return f"{item['pct']:.2f}% ({item['covered']}/{item['total']})"


def write_junit_xml(report: dict, xml_path: Path) -> None:
    """Write a standard JUnit XML report for CI/CD test dashboards."""
    summary = report.get("summary") or {}
    root = ET.Element(
        "testsuites",
        name="UniFlow System Tests",
        tests=str(summary.get("tests", 0)),
        failures=str(summary.get("failures", 0)),
        errors=str(len(report.get("errors") or [])),
        skipped=str((summary.get("pending", 0) or 0) + (summary.get("skipped", 0) or 0)),
        time=f"{(summary.get('duration_ms', 0) or 0) / 1000.0:.3f}",
    )
    for suite in report.get("suites") or []:
        stats = suite.get("stats") or {}
        tests = suite.get("tests") or []
        suite_errors = 1 if suite.get("error") and not tests else 0
        suite_skipped = int(stats.get("pending", 0) or 0) + int(stats.get("skipped", 0) or 0)
        ts_el = ET.SubElement(
            root,
            "testsuite",
            name=suite["spec"],
            tests=str(int(stats.get("tests", 0) or 0) or (1 if suite_errors else 0)),
            failures=str(int(stats.get("failures", 0) or 0)),
            errors=str(suite_errors),
            skipped=str(suite_skipped),
            time=f"{(int(stats.get('duration', 0) or 0)) / 1000.0:.3f}",
        )
        if suite.get("error") and not tests:
            tc = ET.SubElement(ts_el, "testcase", classname=suite["spec"], name="runner", time="0.000")
            err_el = ET.SubElement(tc, "error", message=str(suite["error"]))
            err_el.text = str(suite["error"])
            continue
        for test in tests:
            title = " > ".join(test.get("title") or ["unnamed"])
            dur_s = (int(test.get("duration", 0) or 0)) / 1000.0
            tc = ET.SubElement(ts_el, "testcase", classname=suite["spec"], name=title, time=f"{dur_s:.3f}")
            state = test.get("state")
            if state == "failed":
                msg = test.get("error") or "Test failed"
                fail_el = ET.SubElement(tc, "failure", message=str(msg).splitlines()[0][:200])
                fail_el.text = str(msg)
            elif state in ("pending", "skipped"):
                ET.SubElement(tc, "skipped")
            if test.get("flaky"):
                props = ET.SubElement(tc, "properties")
                ET.SubElement(props, "property", name="flaky", value="true")
                ET.SubElement(props, "property", name="attempts", value=str(test.get("attempts", 2)))

    xml_path.parent.mkdir(parents=True, exist_ok=True)
    if hasattr(ET, "indent"):
        ET.indent(root, space="  ")
    tree = ET.ElementTree(root)
    tree.write(xml_path, encoding="utf-8", xml_declaration=True)


def write_spec_timings(report: dict, path: Path) -> dict[str, float]:
    """Write measured spec durations in seconds as {component: duration_seconds}."""
    timings: dict[str, float] = {}
    for suite in report.get("suites") or []:
        if suite.get("error"):
            continue
        spec_name = Path(str(suite.get("spec") or "")).name
        if spec_name.endswith(".cy.js"):
            comp = spec_name[:-6]
        elif spec_name:
            comp = Path(spec_name).stem
        else:
            continue
        ms = (suite.get("stats") or {}).get("duration")
        if isinstance(ms, (int, float)) and not isinstance(ms, bool) and ms > 0:
            timings[comp] = round(float(ms) / 1000.0, 2)
    if timings:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(dict(sorted(timings.items())), indent=2) + "\n", encoding="utf-8")
    return timings


def write_reports(report: dict, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    json_path = directory / "system-test-report.json"
    md_path = directory / "system-test-report.md"
    junit_path = directory / "junit.xml"
    timings_path = directory / "spec-timings.json"
    write_junit_xml(report, junit_path)
    report["junit_report"] = junit_path.name
    written_timings = write_spec_timings(report, timings_path)
    if written_timings:
        report["timings_report"] = timings_path.name
    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    summary = report.get("summary") or {}
    lines = [
        "# UniFlow Automated System Test Report",
        "",
        f"- Generated: {report['generated_at']}",
        f"- Platform: {report['platform']}",
        f"- Status: {report['status'].upper()}",
        "",
        "| Spec | Tests | Passed | Failed | Pending | Skipped | Flaky | Duration | Status |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for suite in report["suites"]:
        stats = suite.get("stats") or {}
        status = "FAIL" if suite.get("error") or stats.get("failures", 0) else "PASS"
        name = suite["spec"].replace("|", "\\|")
        flaky_count = sum(1 for t in (suite.get("tests") or []) if t.get("flaky") is True)
        dur = _format_duration(stats.get("duration"))
        lines.append(
            f"| {name} | {stats.get('tests', 0)} | {stats.get('passes', 0)} | "
            f"{stats.get('failures', 0)} | {stats.get('pending', 0)} | "
            f"{stats.get('skipped', 0)} | {flaky_count} | {dur} | {status} |"
        )
    lines.append(
        f"| **Total ({summary.get('specs_total', len(report['suites']))} specs)** | "
        f"**{summary.get('tests', 0)}** | **{summary.get('passes', 0)}** | "
        f"**{summary.get('failures', 0)}** | **{summary.get('pending', 0)}** | "
        f"**{summary.get('skipped', 0)}** | **{summary.get('flaky', 0)}** | "
        f"**{_format_duration(summary.get('duration_ms'))}** | **{report['status'].upper()}** |"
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
            "Live AI flows use Gemini. Selected UI tests simulate API failures, AI editor recovery (`performance-review`), "
            "and Discord/Telegram member lookups (`add-project`).",
        ])
        for target in ("frontend", "backend"):
            metrics = coverage.get(target)
            if metrics:
                lines.append(f"\n- **{target.title()} scope:** {metrics['scope']}")
                for label in ("json_report", "html_report"):
                    if metrics.get(label):
                        lines.append(f"  - {label.replace('_', ' ').title()}: `{metrics[label]}`")
    coverage_end = len(lines)

    flaky_tests = report.get("flaky_tests") or []
    if flaky_tests:
        lines.extend(["", "## Flaky tests (passed on retry)", ""])
        for item in flaky_tests:
            lines.append(f"- `{item['spec']}`: {item['title']} (attempts: {item['attempts']})")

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
    print(f"\nReports: {json_path}\n         {md_path}\n         {junit_path}")
    if written_timings:
        print(f"         {timings_path}")
