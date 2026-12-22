"""Collect coverage from an instrumented frontend and Docker backend."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

_BACKEND_SCRIPT = r"""
import json
import os
import signal
import subprocess
import sys
import time

data_file = "/tmp/uniflow-system-coverage"

def process(pid):
    with open(f"/proc/{pid}/cmdline", "rb") as file:
        args = file.read().decode().split("\0")
    with open(f"/proc/{pid}/stat", encoding="utf-8") as file:
        start = file.read().rsplit(")", 1)[1].split()[19]
    required = {"--branch", "--source=app", "--save-signal=USR2", "--data-file=" + data_file}
    if args[1:4] != ["-m", "coverage", "run"] or not required.issubset(args):
        return None
    if "--append" in args or args[-3:-1] != ["-m", "app.main"]:
        return None
    return start

try:
    if sys.argv[1] == "find":
        found = []
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            try:
                start = process(name)
                if start is not None:
                    found.append({"pid": int(name), "start": start})
            except (FileNotFoundError, ProcessLookupError, PermissionError, UnicodeDecodeError):
                continue
        if len(found) != 1:
            raise RuntimeError(f"Expected one instrumented backend process, found {len(found)}.")
        print(json.dumps(found[0]))
    else:
        pid, start = sys.argv[2], sys.argv[3]
        if process(pid) != start:
            raise RuntimeError("The instrumented backend process changed during the test run.")
        try:
            old = os.stat(data_file).st_mtime_ns
        except FileNotFoundError:
            old = None
        os.kill(int(pid), signal.SIGUSR2)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            try:
                if os.stat(data_file).st_mtime_ns != old:
                    break
            except FileNotFoundError:
                pass
            time.sleep(0.1)
        else:
            raise RuntimeError("Backend coverage data was not flushed after SIGUSR2.")
        result = subprocess.run(
            [sys.executable, "-m", "coverage", "json", "--data-file", data_file, "-o", "-"],
            cwd="/app", text=True, capture_output=True, check=True,
        )
        print(result.stdout, end="")
except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
    print(f"Backend coverage error: {error}", file=sys.stderr)
    if isinstance(error, subprocess.CalledProcessError) and error.stderr:
        print(error.stderr, file=sys.stderr)
    sys.exit(1)
"""


class CoverageError(Exception):
    """Coverage could not be collected reliably."""


def _docker(args: list[str]) -> str:
    try:
        result = subprocess.run(
            ["docker", *args], text=True, capture_output=True, check=True
        )
    except FileNotFoundError as exc:
        raise CoverageError("Docker is not installed or not on PATH.") from exc
    except OSError as exc:
        raise CoverageError(f"Could not run Docker: {exc}") from exc
    except subprocess.CalledProcessError as exc:
        detail = exc.stderr.strip() or f"exit code {exc.returncode}"
        raise CoverageError(f"Docker coverage command failed: {detail}") from exc
    return result.stdout


def prepare_backend(container: str | None = None) -> tuple[str, dict]:
    container = container or os.environ.get("BACKEND_CONTAINER")
    if not container:
        names = _docker(["ps", "--format", "{{.Names}}"]).splitlines()
        container = next((name for name in ("backendcontainer", "mycontainer") if name in names), "backendcontainer")
    try:
        process = json.loads(_docker(["exec", "-w", "/app", container, "python", "-c", _BACKEND_SCRIPT, "find"]))
    except (ValueError, KeyError) as exc:
        raise CoverageError(f"Invalid backend coverage preflight response: {exc}") from exc
    if not isinstance(process, dict) or not isinstance(process.get("pid"), int) or not isinstance(process.get("start"), str):
        raise CoverageError("Invalid backend coverage preflight response.")
    return container, process


def _percentage(covered: int, total: int) -> dict:
    if not isinstance(covered, int) or not isinstance(total, int) or not 0 <= covered <= total:
        raise CoverageError(f"Invalid coverage counts: {covered}/{total}")
    return {
        "covered": covered,
        "total": total,
        "pct": round(covered * 100 / total, 2) if total else None,
    }


def collect_backend(container: str, process: dict, report_dir: Path) -> dict:
    output = _docker([
        "exec", "-w", "/app", container, "python", "-c", _BACKEND_SCRIPT,
        "snapshot", str(process["pid"]), process["start"],
    ])
    try:
        data = json.loads(output)
        totals = data["totals"]
        files = data["files"]
        if not files or not totals["num_statements"]:
            raise CoverageError("Backend coverage contains no measured statements.")
        functions = []
        for info in files.values():
            functions.extend(
                function["summary"]
                for name, function in info["functions"].items()
                if name and function["summary"]["num_statements"]
            )
        total = len(functions)
        covered = sum(1 for function in functions if function["covered_lines"])
        metrics = {
            "statements": _percentage(totals["covered_lines"], totals["num_statements"]),
            "functions": _percentage(covered, total),
            "branches": _percentage(totals["covered_branches"], totals["num_branches"]),
            "scope": "Backend app since the instrumented process started; functions with executable statements are counted.",
            "json_report": str(report_dir / "backend-coverage.json"),
        }
    except (ValueError, KeyError, TypeError) as exc:
        raise CoverageError(f"Invalid backend coverage data (coverage.py with function-level JSON is required): {exc}") from exc
    report_dir.mkdir(parents=True, exist_ok=True)
    (report_dir / "backend-coverage.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return metrics


def collect_frontend(raw_dir: Path, source_report_dir: Path, report_dir: Path) -> dict:
    try:
        raw = json.loads((raw_dir / "out.json").read_text(encoding="utf-8"))
        if not isinstance(raw, dict) or not raw:
            raise CoverageError("Frontend coverage is empty. Start Vite with VITE_COVERAGE=true.")
        summary = json.loads((source_report_dir / "coverage-summary.json").read_text(encoding="utf-8"))
        total = summary["total"]
        metrics = {}
        for name in ("statements", "functions", "branches", "lines"):
            item = total[name]
            metrics[name] = _percentage(item["covered"], item["total"])
        if not metrics["statements"]["total"]:
            raise CoverageError("Frontend coverage contains no measured statements.")
        if not (source_report_dir / "index.html").is_file():
            raise CoverageError("Frontend HTML coverage report was not generated.")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise CoverageError(f"Could not read frontend coverage: {exc}") from exc
    destination = report_dir / "frontend-coverage"
    shutil.copytree(source_report_dir, destination, dirs_exist_ok=True)
    metrics["scope"] = "Instrumented frontend modules loaded during this run; unloaded modules are excluded."
    metrics["html_report"] = str(destination / "index.html")
    metrics["json_report"] = str(destination / "coverage-summary.json")
    return metrics
