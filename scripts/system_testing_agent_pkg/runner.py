"""Discover Cypress specs and run the system test suite."""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from .config import E2E_DIR, TESTS_DIR


def _kill_process_tree(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                check=False,
            )
        else:
            os.killpg(proc.pid, signal.SIGKILL)
    except OSError:
        try:
            proc.kill()
        except OSError:
            pass
    try:
        proc.wait(timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        pass


def discover_specs() -> dict[str, str]:
    """Map component names to all specs accepted by Cypress's specPattern."""
    return {
        path.relative_to(TESTS_DIR).as_posix()[: -len(".cy.js")]:
        path.relative_to(E2E_DIR).as_posix()
        for path in sorted(TESTS_DIR.rglob("*.cy.js"))
        if path.is_file()
    }


def run_specs(
    specs: list[str],
    browser: str,
    coverage_env: dict[str, str] | None = None,
    timeout_seconds: int | None = None,
    stall_timeout_seconds: int | None = None,
) -> tuple[dict, int]:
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
                # Silence the test browser without changing the desktop's audio settings.
                args = env.get("ELECTRON_EXTRA_LAUNCH_ARGS", "")
                env["ELECTRON_EXTRA_LAUNCH_ARGS"] = f"{args} --mute-audio".strip()
                if sys.platform.startswith("linux"):
                    env["PULSE_SERVER"] = f"unix:{tmp}/no-audio"
                    env["PIPEWIRE_REMOTE"] = f"{tmp}/no-audio"
                # Keep Electron connections off the desktop session bus.
                desktop = any(env.get(key) for key in ("DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY"))
                if sys.platform.startswith("linux") and desktop:
                    if not shutil.which("dbus-run-session"):
                        return {"error": "Install dbus-run-session to isolate Cypress from the desktop."}, 1
                    command = ["dbus-run-session", "--", *command]
                    env["NO_AT_BRIDGE"] = "1"
                    env.pop("AT_SPI_BUS_ADDRESS", None)
                popen_kwargs: dict = {
                    "cwd": E2E_DIR,
                    "env": env,
                    "stdout": subprocess.PIPE,
                    "stderr": subprocess.STDOUT,
                    "text": True,
                    "encoding": "utf-8",
                    "errors": "replace",
                    "bufsize": 1,
                }
                if os.name != "nt":
                    popen_kwargs["start_new_session"] = True
                proc = subprocess.Popen(command, **popen_kwargs)
                started = time.monotonic()
                last_output = started
                lock = threading.Lock()

                def _pump() -> None:
                    nonlocal last_output
                    assert proc.stdout is not None
                    try:
                        for line in proc.stdout:
                            with lock:
                                last_output = time.monotonic()
                            sys.stdout.write(line)
                            sys.stdout.flush()
                    except OSError:
                        pass

                reader = threading.Thread(target=_pump, daemon=True)
                reader.start()

                while True:
                    rc = proc.poll()
                    if rc is not None:
                        exit_code = rc
                        break
                    now = time.monotonic()
                    if timeout_seconds and (now - started) >= timeout_seconds:
                        _kill_process_tree(proc)
                        reader.join(timeout=2)
                        result["error"] = f"Cypress timed out after {timeout_seconds}s."
                        result["timed_out"] = True
                        return result, 124
                    with lock:
                        idle_for = now - last_output
                    if stall_timeout_seconds and idle_for >= stall_timeout_seconds:
                        _kill_process_tree(proc)
                        reader.join(timeout=2)
                        result["error"] = f"Cypress stalled (no output for {stall_timeout_seconds}s)."
                        result["timed_out"] = True
                        return result, 124
                    time.sleep(0.5)

                reader.join(timeout=2)
                if output.is_file():
                    result = json.loads(output.read_text(encoding="utf-8"))
                else:
                    result["error"] = "Cypress did not produce results; see runner output above."
            except (OSError, ValueError) as exc:
                result["error"] = f"Could not run Cypress or read its results: {exc}"
    return result, exit_code
