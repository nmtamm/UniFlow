"""Backend (src/backend) unit test and coverage runner."""

from __future__ import annotations

from pathlib import Path

from ..config import BACKEND_DIR, BACKEND_EXCLUDED_TESTS, COMPONENT_SUITES
from ..models import SuiteResult
from . import execute_python_unittest_suite


def _discover_backend_unit_tests() -> list[str]:
    """Discover backend test_unit_*.py files excluding live system tests."""
    tests_dir = BACKEND_DIR / "tests"
    if not tests_dir.is_dir():
        return []
    return [
        f"tests/{p.name}"
        for p in sorted(tests_dir.glob("test_unit_*.py"))
        if p.name not in BACKEND_EXCLUDED_TESTS
    ]


def run_backend_suite(
    component: str,
    py_exe: str,
    report_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run backend unittest suite (and optional coverage.py branch/statement/method metrics)."""
    suite_name = f"Backend ({component})"
    cfg = COMPONENT_SUITES.get(component)
    if cfg is not None:
        be_tests = cfg["be_tests"]
        if not be_tests:
            return SuiteResult(name=suite_name)
        unit_args = ["-m", "unittest", *be_tests, "-v"]
        include_arg = ",".join(cfg["be_cov_include"]) or None
    else:
        discovered = _discover_backend_unit_tests()
        if not discovered:
            return SuiteResult(
                name=suite_name,
                exit_code=1,
                runner_error=f"No unit tests found under {BACKEND_DIR / 'tests'}",
            )
        unit_args = ["-m", "unittest", *discovered, "-v"]
        include_arg = None

    source_arg = "app,discord_bot" if (BACKEND_DIR / "discord_bot").is_dir() else "app"
    return execute_python_unittest_suite(
        suite_name=suite_name,
        work_dir=BACKEND_DIR,
        py_exe=py_exe,
        unit_args=unit_args,
        source_arg=source_arg,
        include_arg=include_arg,
        cov_data_file=report_dir / ".coverage.be",
        cov_json_file=report_dir / "backend-coverage.json",
        cov_html_dir=report_dir / "backend-htmlcov",
        with_coverage=with_coverage,
    )
