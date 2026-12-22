"""Discover Cypress specs and run the system test suite."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from .config import E2E_DIR, TESTS_DIR


def discover_specs() -> dict[str, str]:
    """Map component names to all specs accepted by Cypress's specPattern."""
    return {
        path.relative_to(TESTS_DIR).as_posix()[: -len(".cy.js")]:
        path.relative_to(E2E_DIR).as_posix()
        for path in sorted(TESTS_DIR.rglob("*.cy.js"))
        if path.is_file()
    }


def run_specs(specs: list[str], browser: str, coverage_env: dict[str, str] | None = None) -> tuple[dict, int]:
    node = shutil.which("node")
    result: dict = {}
    exit_code = 1
    if not node:
        result["error"] = "Node.js not found on PATH."
    elif not (E2E_DIR / "node_modules" / "cypress").is_dir():
        result["error"] = "Cypress is not installed. Run npm ci in e2e and then npx cypress install."
    else:
        with tempfile.TemporaryDirectory(prefix="uniflow-system-test-") as tmp:
            output = Path(tmp) / "results.json"
            command = [node, str(E2E_DIR / "system-test-runner.cjs"), str(output), browser, *specs]
            print(f"Running {len(specs)} Cypress spec(s) with {browser}...", flush=True)
            try:
                env = os.environ.copy()
                if coverage_env:
                    env.update(coverage_env)
                exit_code = subprocess.run(command, cwd=E2E_DIR, env=env, check=False).returncode
                if output.is_file():
                    result = json.loads(output.read_text(encoding="utf-8"))
                else:
                    result["error"] = "Cypress did not produce results; see runner output above."
            except (OSError, ValueError) as exc:
                result["error"] = f"Could not run Cypress or read its results: {exc}"
    return result, exit_code
