"""Telegram server (src/telegram_server) unit test and coverage runner."""

from __future__ import annotations

from pathlib import Path

from ..config import TELEGRAM_DIR
from ..models import SuiteResult
from . import execute_python_unittest_suite


def run_telegram_suite(
    py_exe: str,
    report_dir: Path,
    with_coverage: bool,
) -> SuiteResult:
    """Run telegram_server unit tests with branch + AST method coverage."""
    return execute_python_unittest_suite(
        suite_name="Telegram Server (all)",
        work_dir=TELEGRAM_DIR,
        py_exe=py_exe,
        unit_args=["-m", "unittest", "discover", "-s", "tests", "-v"],
        source_arg="app",
        include_arg=None,
        cov_data_file=report_dir / ".coverage.tg",
        cov_json_file=report_dir / "telegram-coverage.json",
        cov_html_dir=report_dir / "telegram-htmlcov",
        with_coverage=with_coverage,
    )
