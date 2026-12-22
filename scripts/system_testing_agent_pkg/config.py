"""Repository paths for system test execution and reporting."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
E2E_DIR = ROOT / "e2e"
TESTS_DIR = E2E_DIR / "tests"
DEFAULT_REPORT_DIR = ROOT / "e2e" / "system_tests_report"
