"""CLI argument parsing and suite orchestration for the Unit Testing Agent."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from pathlib import Path

from .config import COMPONENT_CHOICES, DEFAULT_REPORT_DIR, TELEGRAM_DIR
from .env import find_backend_python, get_platform_name
from .models import SuiteResult
from .reporters import print_console_summary, write_json_report, write_markdown_report
from .runners.backend import run_backend_suite
from .runners.frontend import run_frontend_suite
from .runners.telegram import run_telegram_suite


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="UniFlow Automated Unit Testing Agent (Backend + Telegram + Frontend + Coverage)."
    )
    parser.add_argument(
        "--component",
        choices=COMPONENT_CHOICES,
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
    platform_name = get_platform_name()

    suites: list[SuiteResult] = []
    if args.target in ("both", "backend"):
        suites.append(run_backend_suite(component, py_exe, report_dir, with_coverage))
        if component == "all" and TELEGRAM_DIR.is_dir():
            suites.append(run_telegram_suite(py_exe, report_dir, with_coverage))

    if args.target in ("both", "frontend"):
        suites.append(run_frontend_suite(component, report_dir, with_coverage))

    timestamp_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    report_json = report_dir / "unit-test-report.json"
    report_md = report_dir / "unit-test-report.md"

    write_json_report(
        report_json,
        timestamp_iso,
        platform_name,
        component,
        args.target,
        with_coverage,
        suites,
    )
    write_markdown_report(report_md, timestamp_iso, platform_name, component, suites)
    print_console_summary(component, suites, report_json, report_md)

    has_failures = any(
        s.failed > 0 or s.errored > 0 or s.runner_error is not None or s.exit_code != 0
        for s in suites
    )
    return 1 if has_failures else 0
