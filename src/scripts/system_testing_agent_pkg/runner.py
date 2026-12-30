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


_ACTIVE_PROCS: set[subprocess.Popen] = set()
_PROC_LOCK = threading.Lock()

_STALL_NOISE_PATTERNS = (
    "timed out waiting for the browser to connect",
    "still waiting to connect to",
)
_CONNECT_RETRY_PATTERN = "timed out waiting for the browser to connect"
_FATAL_BROWSER_PATTERNS = (
    "the browser process unexpectedly exited",
    "browser was not found",
)


def _register_proc(proc: subprocess.Popen) -> None:
    with _PROC_LOCK:
        _ACTIVE_PROCS.add(proc)


def _unregister_proc(proc: subprocess.Popen) -> None:
    with _PROC_LOCK:
        _ACTIVE_PROCS.discard(proc)


def kill_active_processes() -> None:
    """Best-effort termination of all active Cypress subprocess trees."""
    with _PROC_LOCK:
        procs = list(_ACTIVE_PROCS)
    for proc in procs:
        _kill_process_tree(proc)
        _unregister_proc(proc)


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


def _build_cypress_command(
    node: str,
    output: Path,
    browser: str,
    specs: list[str],
    env: dict[str, str],
    tmp: str,
) -> tuple[list[str], str | None]:
    """Build Cypress invocation command and configure Linux headless/session isolation."""
    command = [node, str(E2E_DIR / "system-test-runner.cjs"), str(output), browser, *specs]

    # Silence the test browser without changing the desktop's audio settings.
    args = env.get("ELECTRON_EXTRA_LAUNCH_ARGS", "")
    if "--mute-audio" not in args.split():
        env["ELECTRON_EXTRA_LAUNCH_ARGS"] = f"{args} --mute-audio".strip()

    if sys.platform.startswith("linux"):
        env["PULSE_SERVER"] = f"unix:{tmp}/no-audio"
        env["PIPEWIRE_REMOTE"] = f"{tmp}/no-audio"
        has_display = bool(env.get("DISPLAY") or env.get("WAYLAND_DISPLAY"))
        has_dbus = bool(env.get("DBUS_SESSION_BUS_ADDRESS"))
        if not has_display:
            if not shutil.which("xvfb-run"):
                return [], "Install xvfb (xvfb-run) to run Cypress headlessly on Linux without DISPLAY."
            command = ["xvfb-run", "--auto-servernum", "--server-args=-screen 0 1440x900x24", *command]
            if shutil.which("dbus-run-session"):
                command = ["dbus-run-session", "--", *command]
                env["NO_AT_BRIDGE"] = "1"
                env.pop("AT_SPI_BUS_ADDRESS", None)
        elif has_display or has_dbus:
            if not shutil.which("dbus-run-session"):
                return [], "Install dbus-run-session to isolate Cypress from the desktop."
            command = ["dbus-run-session", "--", *command]
            env["NO_AT_BRIDGE"] = "1"
            env.pop("AT_SPI_BUS_ADDRESS", None)

    return command, None


def _write_stdout(text: str, output_lock: threading.Lock | None) -> None:
    if output_lock is not None:
        with output_lock:
            sys.stdout.write(text)
            sys.stdout.flush()
    else:
        sys.stdout.write(text)
        sys.stdout.flush()


def run_specs(
    specs: list[str],
    browser: str,
    coverage_env: dict[str, str] | None = None,
    timeout_seconds: int | None = None,
    stall_timeout_seconds: int | None = None,
    log_file: Path | None = None,
    line_prefix: str = "",
    output_lock: threading.Lock | None = None,
    browser_connect_retry_limit: int = 2,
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
            env = os.environ.copy()
            if coverage_env:
                env.update(coverage_env)
            command, cmd_err = _build_cypress_command(node, output, browser, specs, env, tmp)
            if cmd_err:
                return {"error": cmd_err}, 1

            _write_stdout(f"{line_prefix}Running {len(specs)} Cypress spec(s) with {browser}...\n", output_lock)
            log_handle = None
            proc: subprocess.Popen | None = None
            try:
                if log_file is not None:
                    log_file.parent.mkdir(parents=True, exist_ok=True)
                    log_handle = open(log_file, "w", encoding="utf-8", errors="replace")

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
                _register_proc(proc)
                started = time.monotonic()
                last_output = started
                lock = threading.Lock()
                connect_retry_hits = 0
                fail_fast_reason: str | None = None
                fatal_detected_at: float | None = None
                fatal_reason: str | None = None

                def _pump() -> None:
                    nonlocal last_output, connect_retry_hits, fail_fast_reason, fatal_detected_at, fatal_reason
                    assert proc is not None and proc.stdout is not None
                    try:
                        for line in proc.stdout:
                            lowered = line.lower()
                            is_noise = any(pat in lowered for pat in _STALL_NOISE_PATTERNS)
                            with lock:
                                if not is_noise:
                                    last_output = time.monotonic()
                                if _CONNECT_RETRY_PATTERN in lowered:
                                    connect_retry_hits += 1
                                    if (
                                        browser_connect_retry_limit > 0
                                        and connect_retry_hits >= browser_connect_retry_limit
                                        and fail_fast_reason is None
                                    ):
                                        fail_fast_reason = (
                                            f"Cypress browser failed to connect "
                                            f"({connect_retry_hits} retries; fail-fast triggered)."
                                        )
                                if fatal_detected_at is None and any(pat in lowered for pat in _FATAL_BROWSER_PATTERNS):
                                    fatal_detected_at = time.monotonic()
                                    fatal_reason = "Cypress browser process exited unexpectedly."
                            if log_handle is not None:
                                log_handle.write(line)
                                log_handle.flush()
                            _write_stdout(f"{line_prefix}{line}" if line_prefix else line, output_lock)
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
                    with lock:
                        ff_reason = fail_fast_reason
                        fat_at = fatal_detected_at
                        fat_reason = fatal_reason
                        idle_for = now - last_output
                    if ff_reason is not None:
                        _kill_process_tree(proc)
                        reader.join(timeout=2)
                        result["error"] = ff_reason
                        result["timed_out"] = True
                        return result, 124
                    if fat_at is not None and (now - fat_at) >= 8.0:
                        _kill_process_tree(proc)
                        reader.join(timeout=2)
                        result["error"] = fat_reason or "Cypress browser process exited unexpectedly."
                        result["timed_out"] = True
                        return result, 124
                    if timeout_seconds and (now - started) >= timeout_seconds:
                        _kill_process_tree(proc)
                        reader.join(timeout=2)
                        result["error"] = f"Cypress timed out after {timeout_seconds}s."
                        result["timed_out"] = True
                        return result, 124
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
            finally:
                if proc is not None:
                    _unregister_proc(proc)
                if log_handle is not None:
                    try:
                        log_handle.close()
                    except OSError:
                        pass
    return result, exit_code
