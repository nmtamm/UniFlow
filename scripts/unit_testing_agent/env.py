"""Cross-platform environment resolution, pre-flight checks, and subprocess helpers."""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path

from .config import BACKEND_DIR, FRONTEND_DIR, REPO_ROOT


def get_platform_name() -> str:
    """Return normalized platform identifier (Windows / Linux / Darwin)."""
    return platform.system() or sys.platform


def to_posix_path(path: str | Path) -> str:
    """Normalize a filesystem path to POSIX forward-slash format."""
    if not path:
        return ""
    return str(path).replace("\\", "/")


def find_backend_python() -> str:
    """Resolve Python via VIRTUAL_ENV, .venv, src/backend/.venv, venv, or sys.executable."""
    candidates: list[Path] = []
    venv_env = os.environ.get("VIRTUAL_ENV")
    if venv_env:
        venv_root = Path(venv_env)
        candidates.extend(
            [
                venv_root / "Scripts" / "python.exe",
                venv_root / "bin" / "python",
            ]
        )

    for base in (REPO_ROOT / ".venv", BACKEND_DIR / ".venv", REPO_ROOT / "venv"):
        candidates.extend(
            [
                base / "Scripts" / "python.exe",
                base / "bin" / "python",
            ]
        )

    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return sys.executable


def find_vitest_command() -> list[str]:
    """Resolve local Vitest binary first, then fall back to npx."""
    local_candidates = [
        FRONTEND_DIR / "node_modules" / ".bin" / "vitest.cmd",
        FRONTEND_DIR / "node_modules" / ".bin" / "vitest",
    ]
    for candidate in local_candidates:
        if candidate.is_file():
            return [str(candidate)]

    npx_exe = shutil.which("npx.cmd") or shutil.which("npx")
    if npx_exe:
        return [npx_exe, "vitest"]
    return ["npx", "vitest"]


def _coverage_install_hint(py_exe: str) -> str:
    os_name = get_platform_name()
    if os_name == "Windows":
        return f'Run: "{py_exe}" -m pip install coverage'
    if os_name == "Darwin":
        return f"Run: '{py_exe}' -m pip install coverage (or: brew install python && pip install coverage)"
    return f"Run: '{py_exe}' -m pip install coverage"


def _node_install_hint() -> str:
    os_name = get_platform_name()
    if os_name == "Windows":
        return f'Run in "{FRONTEND_DIR}": npm ci (or npm install)'
    if os_name == "Darwin":
        return f"Run in '{FRONTEND_DIR}': npm ci (install Node >=20.19 via brew install node if missing)"
    return f"Run in '{FRONTEND_DIR}': npm ci (install Node >=20.19 if missing)"


def check_backend_preflight(py_exe: str, with_coverage: bool) -> str | None:
    """Verify Python executable and coverage package (when requested)."""
    if not Path(py_exe).is_file() and shutil.which(py_exe) is None:
        return f"Python executable not found: {py_exe}"
    if with_coverage:
        proc = subprocess.run(
            [py_exe, "-c", "import coverage"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        if proc.returncode != 0:
            return f"Python 'coverage' package is not installed for {py_exe}. {_coverage_install_hint(py_exe)}"
    return None


def check_frontend_preflight() -> str | None:
    """Verify frontend node_modules and Vitest availability."""
    node_modules = FRONTEND_DIR / "node_modules"
    if not node_modules.is_dir():
        return f"Frontend node_modules directory not found at {to_posix_path(node_modules)}. {_node_install_hint()}"
    vitest_cmd = find_vitest_command()
    exe = vitest_cmd[0]
    if not Path(exe).is_file() and shutil.which(exe) is None:
        return f"Vitest / npx executable not found ({exe}). {_node_install_hint()}"
    return None


def build_backend_env(extra_pythonpath: Path | None = None) -> dict[str, str]:
    """Build subprocess environment with safe dummy DB defaults for unit tests."""
    env = os.environ.copy()
    env.setdefault("SERVER", "localhost")
    env.setdefault("DATABASE", "uniflow_test")
    env.setdefault("UID", "sa")
    env.setdefault("PWD", "test-password")
    env["PYTHONIOENCODING"] = "utf-8"
    if extra_pythonpath is not None:
        existing = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = (
            f"{extra_pythonpath}{os.pathsep}{existing}" if existing else str(extra_pythonpath)
        )
    return env


def run_subprocess(
    cmd: list[str], cwd: Path, env: dict[str, str] | None = None
) -> tuple[int, str, float]:
    """Run a subprocess, capturing combined stdout+stderr and elapsed seconds."""
    start = time.perf_counter()
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    elapsed = time.perf_counter() - start
    return proc.returncode, proc.stdout or "", elapsed
