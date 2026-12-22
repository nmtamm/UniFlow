"""Run Cypress system tests and produce a consolidated report."""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

from .config import DEFAULT_REPORT_DIR, TESTS_DIR
from .coverage import CoverageError, collect_backend, collect_frontend, prepare_backend
from .reporters import build_report, write_reports
from .runner import discover_specs, run_specs
from .services import ServiceError, managed_services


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
    if component != "all" and component not in components:
        print(f"Unknown component {component!r}. Use --list to see available specs.", file=sys.stderr)
        return 2
    specs = list(components.values()) if component == "all" else [components[component]]
    if not specs:
        print(f"No Cypress specs found in {TESTS_DIR}.", file=sys.stderr)
        return 1
    if any("," in spec for spec in specs):
        print("Cypress spec paths cannot contain commas.", file=sys.stderr)
        return 1

    report_dir = args.report_dir.resolve()
    coverage = {"enabled": not args.no_coverage, "frontend": None, "backend": None, "errors": []}
    result: dict = {}
    exit_code = 0

    def run(service_env: dict[str, str]) -> tuple[dict, int]:
        if args.no_coverage:
            return run_specs(specs, args.browser, service_env)
        try:
            container, process = prepare_backend(service_env.get("BACKEND_CONTAINER"))
        except CoverageError as exc:
            coverage["errors"].append(f"Backend preflight: {exc}")
            return {}, 0
        with tempfile.TemporaryDirectory(prefix="uniflow-system-coverage-") as tmp:
            raw_dir = Path(tmp) / "raw"
            frontend_dir = Path(tmp) / "frontend"
            run_env = {
                **service_env,
                "UNIFLOW_COVERAGE_RAW_DIR": str(raw_dir),
                "UNIFLOW_COVERAGE_REPORT_DIR": str(frontend_dir),
            }
            run_result, run_exit = run_specs(specs, args.browser, run_env)
            if run_result.get("runs"):
                try:
                    coverage["frontend"] = collect_frontend(raw_dir, frontend_dir, report_dir)
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Frontend: {exc}")
                try:
                    coverage["backend"] = collect_backend(container, process, report_dir)
                except (CoverageError, OSError) as exc:
                    coverage["errors"].append(f"Backend: {exc}")
            else:
                coverage["errors"].append("Coverage not collected because no specs ran.")
            return run_result, run_exit

    try:
        if args.existing_services:
            result, exit_code = run({})
        else:
            print("Starting dedicated services using the configured database. Tests can modify or delete data.", flush=True)
            with managed_services(not args.no_coverage) as service_env:
                result, exit_code = run(service_env)
    except (ServiceError, OSError) as exc:
        previous_error = result.get("error")
        result["error"] = (
            f"{previous_error}\nApplication services: {exc}"
            if previous_error else f"Application services: {exc}"
        )
    report = build_report(specs, result, exit_code, coverage)
    write_reports(report, report_dir)
    return 0 if report["status"] == "passed" else 1
