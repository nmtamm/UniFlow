"""Collect coverage from an instrumented frontend and Docker backend."""

from __future__ import annotations

import fnmatch
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from .config import E2E_DIR, ROOT, SYSTEM_COMPONENT_SCOPES

_BACKEND_SCRIPT = r"""
import json
import os
import signal
import subprocess
import sys
import time

data_file = "/tmp/uniflow-system-coverage"
ack_file = "/tmp/uniflow-system-coverage.ack"

def process(pid):
    with open(f"/proc/{pid}/cmdline", "rb") as file:
        args = file.read().decode().split("\0")
    with open(f"/proc/{pid}/stat", encoding="utf-8") as file:
        start = file.read().rsplit(")", 1)[1].split()[19]
    is_coverage_cli = args[1:4] == ["-m", "coverage", "run"]
    is_launcher_cli = args[1:3] == ["/tmp/coverage_launcher.py", "run"]
    required = {"--branch", "--source=app", "--save-signal=USR2", "--data-file=" + data_file}
    if not (is_coverage_cli or is_launcher_cli) or not required.issubset(args):
        return None
    if "--append" in args or args[-3:-1] != ["-m", "app.main"]:
        return None
    return start, is_launcher_cli

def _read_ack():
    try:
        with open(ack_file, encoding="utf-8") as file:
            return file.read()
    except FileNotFoundError:
        return None

try:
    if sys.argv[1] == "find":
        found = []
        for name in os.listdir("/proc"):
            if not name.isdigit():
                continue
            try:
                info = process(name)
                if info is not None:
                    found.append({"pid": int(name), "start": info[0]})
            except (FileNotFoundError, ProcessLookupError, PermissionError, UnicodeDecodeError):
                continue
        if len(found) != 1:
            raise RuntimeError(f"Expected one instrumented backend process, found {len(found)}.")
        print(json.dumps(found[0]))
    else:
        pid, start = sys.argv[2], sys.argv[3]
        info = process(pid)
        if info is None or info[0] != start:
            raise RuntimeError("The instrumented backend process changed during the test run.")
        uses_ack = info[1]
        old_ack = _read_ack() if uses_ack else None
        try:
            old_mtime = os.stat(data_file).st_mtime_ns
        except FileNotFoundError:
            old_mtime = None
        os.kill(int(pid), signal.SIGUSR2)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if uses_ack:
                current_ack = _read_ack()
                if current_ack is not None and current_ack != old_ack and os.path.isfile(data_file):
                    break
            else:
                try:
                    if os.stat(data_file).st_mtime_ns != old_mtime:
                        break
                except FileNotFoundError:
                    pass
            time.sleep(0.05)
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


def _rel_report_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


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


def _normalize_be_path(path: str) -> str:
    norm = path.replace("\\", "/")
    if "/app/" in norm:
        norm = norm.split("/app/", 1)[1]
    return norm.lstrip("/")


def _normalize_fe_path(path: str) -> str:
    norm = path.replace("\\", "/")
    marker = "/src/frontend/src/"
    if marker in norm:
        return "src/" + norm.rsplit(marker, 1)[1]
    if "/src/" in norm:
        return "src/" + norm.rsplit("/src/", 1)[1]
    return norm.lstrip("/")


def _matches(rel_path: str, includes: list[str], excludes: list[str] | None = None) -> bool:
    if not any(fnmatch.fnmatch(rel_path, pattern) for pattern in includes):
        return False
    if excludes and any(fnmatch.fnmatch(rel_path, pattern) for pattern in excludes):
        return False
    return True


def _merged_scope(component_names: list[str], key: str, exclude_key: str | None = None) -> tuple[list[str], list[str]]:
    includes: list[str] = []
    excludes: list[str] = []
    for name in component_names:
        scope = SYSTEM_COMPONENT_SCOPES.get(name, {})
        for pattern in scope.get(key, []):
            if pattern not in includes:
                includes.append(pattern)
        if exclude_key:
            for pattern in scope.get(exclude_key, []):
                if pattern not in excludes:
                    excludes.append(pattern)
    return includes, excludes


def _aggregate_backend(files: dict, includes: list[str] | None = None) -> dict | None:
    covered_lines = 0
    num_statements = 0
    covered_branches = 0
    num_branches = 0
    functions_total = 0
    functions_covered = 0
    matched_files = 0
    for raw_path, info in files.items():
        rel_path = _normalize_be_path(raw_path)
        if includes is not None and not _matches(rel_path, includes):
            continue
        matched_files += 1
        summary = info["summary"]
        covered_lines += summary["covered_lines"]
        num_statements += summary["num_statements"]
        covered_branches += summary["covered_branches"]
        num_branches += summary["num_branches"]
        for name, function in info["functions"].items():
            fn_summary = function["summary"]
            if name and fn_summary["num_statements"]:
                functions_total += 1
                if fn_summary["covered_lines"]:
                    functions_covered += 1
    if not matched_files or not num_statements:
        return None
    return {
        "files": matched_files,
        "statements": _percentage(covered_lines, num_statements),
        "functions": _percentage(functions_covered, functions_total),
        "branches": _percentage(covered_branches, num_branches),
    }


def snapshot_backend_json(container: str, process: dict) -> dict:
    command = [
        "exec", "-w", "/app", container, "python", "-c", _BACKEND_SCRIPT,
        "snapshot", str(process["pid"]), process["start"],
    ]
    try:
        output = _docker(command)
    except CoverageError as exc:
        if "Backend coverage data was not flushed after SIGUSR2" not in str(exc):
            raise
        # Retry only the snapshot, never replay a spec's database writes.
        output = _docker(command)
    try:
        data = json.loads(output)
        totals = data["totals"]
        files = data["files"]
        if not files or not totals["num_statements"]:
            raise CoverageError("Backend coverage contains no measured statements.")
        return data
    except (ValueError, KeyError, TypeError) as exc:
        raise CoverageError(
            f"Invalid backend coverage data (coverage.py with function-level JSON is required): {exc}"
        ) from exc


def _merge_branch_list(existing: list, incoming: list) -> list:
    seen = {tuple(item) for item in existing}
    merged = list(existing)
    for item in incoming:
        key = tuple(item)
        if key not in seen:
            seen.add(key)
            merged.append(item)
    return merged


def _recompute_node_summary(
    executed_lines: list[int],
    missing_lines: list[int],
    excluded_lines: list[int],
    executed_branches: list[list[int]],
    missing_branches: list[list[int]],
) -> dict:
    exec_set = set(executed_lines)
    miss_lines = sorted(set(missing_lines) - exec_set)
    exec_lines = sorted(exec_set)
    num_statements = len(exec_lines) + len(miss_lines)

    exec_br_set = {tuple(b) for b in executed_branches}
    miss_br = [list(b) for b in sorted({tuple(b) for b in missing_branches} - exec_br_set)]
    exec_br = [list(b) for b in sorted(exec_br_set)]
    num_branches = len(exec_br) + len(miss_br)

    denom = num_statements + num_branches
    pct = round(((len(exec_lines) + len(exec_br)) * 100 / denom), 2) if denom else 100.0
    stmt_pct = round((len(exec_lines) * 100 / num_statements), 2) if num_statements else 100.0
    br_pct = round((len(exec_br) * 100 / num_branches), 2) if num_branches else 100.0
    return {
        "executed_lines": exec_lines,
        "missing_lines": miss_lines,
        "excluded_lines": sorted(set(excluded_lines)),
        "executed_branches": exec_br,
        "missing_branches": miss_br,
        "summary": {
            "covered_lines": len(exec_lines),
            "num_statements": num_statements,
            "percent_covered": pct,
            "percent_covered_display": f"{pct:.0f}",
            "missing_lines": len(miss_lines),
            "excluded_lines": len(set(excluded_lines)),
            "percent_statements_covered": stmt_pct,
            "percent_statements_covered_display": f"{stmt_pct:.0f}",
            "num_branches": num_branches,
            "num_partial_branches": 0,
            "covered_branches": len(exec_br),
            "missing_branches": len(miss_br),
            "percent_branches_covered": br_pct,
            "percent_branches_covered_display": f"{br_pct:.0f}",
        },
    }


def merge_backend_snapshots(
    snapshots: list[dict],
    report_dir: Path,
    component_names: list[str] | None = None,
) -> dict:
    if not snapshots:
        raise CoverageError("Backend coverage contains no measured statements.")
    if len(snapshots) == 1:
        data = snapshots[0]
    else:
        merged_files: dict[str, dict] = {}
        for snap in snapshots:
            for path, info in snap.get("files", {}).items():
                if path not in merged_files:
                    merged_files[path] = json.loads(json.dumps(info))
                    continue
                cur = merged_files[path]
                cur["executed_lines"] = sorted(set(cur.get("executed_lines", [])) | set(info.get("executed_lines", [])))
                cur["excluded_lines"] = sorted(set(cur.get("excluded_lines", [])) | set(info.get("excluded_lines", [])))
                cur["missing_lines"] = sorted(
                    (set(cur.get("missing_lines", [])) | set(info.get("missing_lines", []))) - set(cur["executed_lines"])
                )
                cur["executed_branches"] = _merge_branch_list(
                    cur.get("executed_branches", []), info.get("executed_branches", [])
                )
                cur["missing_branches"] = _merge_branch_list(
                    cur.get("missing_branches", []), info.get("missing_branches", [])
                )
                cur_funcs = cur.setdefault("functions", {})
                for fname, finfo in info.get("functions", {}).items():
                    if fname not in cur_funcs:
                        cur_funcs[fname] = json.loads(json.dumps(finfo))
                    else:
                        cf = cur_funcs[fname]
                        cf["executed_lines"] = sorted(set(cf.get("executed_lines", [])) | set(finfo.get("executed_lines", [])))
                        cf["excluded_lines"] = sorted(set(cf.get("excluded_lines", [])) | set(finfo.get("excluded_lines", [])))
                        cf["missing_lines"] = sorted(
                            (set(cf.get("missing_lines", [])) | set(finfo.get("missing_lines", []))) - set(cf["executed_lines"])
                        )
                        cf["executed_branches"] = _merge_branch_list(
                            cf.get("executed_branches", []), finfo.get("executed_branches", [])
                        )
                        cf["missing_branches"] = _merge_branch_list(
                            cf.get("missing_branches", []), finfo.get("missing_branches", [])
                        )

        total_cov_lines = 0
        total_stmts = 0
        total_miss_lines = 0
        total_excl_lines = 0
        total_br = 0
        total_cov_br = 0
        total_miss_br = 0
        for path, cur in merged_files.items():
            recomputed = _recompute_node_summary(
                cur.get("executed_lines", []),
                cur.get("missing_lines", []),
                cur.get("excluded_lines", []),
                cur.get("executed_branches", []),
                cur.get("missing_branches", []),
            )
            cur.update(recomputed)
            for fname, cf in cur.get("functions", {}).items():
                f_rec = _recompute_node_summary(
                    cf.get("executed_lines", []),
                    cf.get("missing_lines", []),
                    cf.get("excluded_lines", []),
                    cf.get("executed_branches", []),
                    cf.get("missing_branches", []),
                )
                cf.update(f_rec)
            s = cur["summary"]
            total_cov_lines += s["covered_lines"]
            total_stmts += s["num_statements"]
            total_miss_lines += s["missing_lines"]
            total_excl_lines += s["excluded_lines"]
            total_br += s["num_branches"]
            total_cov_br += s["covered_branches"]
            total_miss_br += s["missing_branches"]

        denom = total_stmts + total_br
        total_pct = round(((total_cov_lines + total_cov_br) * 100 / denom), 2) if denom else 100.0
        data = {
            "meta": snapshots[0].get("meta", {}),
            "files": merged_files,
            "totals": {
                "covered_lines": total_cov_lines,
                "num_statements": total_stmts,
                "percent_covered": total_pct,
                "percent_covered_display": f"{total_pct:.0f}",
                "missing_lines": total_miss_lines,
                "excluded_lines": total_excl_lines,
                "num_branches": total_br,
                "num_partial_branches": 0,
                "covered_branches": total_cov_br,
                "missing_branches": total_miss_br,
            },
        }

    overall = _aggregate_backend(data["files"], None)
    if overall is None:
        raise CoverageError("Backend coverage contains no measured statements.")
    includes, _ = _merged_scope(component_names or [], "be_cov_include")
    scoped = _aggregate_backend(data["files"], includes) if includes else None
    out_path = report_dir / "backend-coverage.json"
    report_dir.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return {
        "statements": overall["statements"],
        "functions": overall["functions"],
        "branches": overall["branches"],
        "overall": overall,
        "scoped": scoped,
        "scope": "Backend app since the instrumented process started; scoped rows filter to modules owned by the executed spec(s).",
        "json_report": _rel_report_path(out_path),
    }


def collect_backend(
    container: str,
    process: dict,
    report_dir: Path,
    component_names: list[str] | None = None,
) -> dict:
    data = snapshot_backend_json(container, process)
    return merge_backend_snapshots([data], report_dir, component_names)


def _aggregate_frontend(summary: dict, includes: list[str], excludes: list[str]) -> dict | None:
    acc = {name: [0, 0] for name in ("statements", "functions", "branches", "lines")}
    matched_files = 0
    for raw_path, entry in summary.items():
        if raw_path == "total":
            continue
        rel_path = _normalize_fe_path(raw_path)
        if not _matches(rel_path, includes, excludes):
            continue
        matched_files += 1
        for name in acc:
            item = entry[name]
            acc[name][0] += int(item["covered"])
            acc[name][1] += int(item["total"])
    if not matched_files or not acc["statements"][1]:
        return None
    return {
        "files": matched_files,
        **{name: _percentage(vals[0], vals[1]) for name, vals in acc.items()},
    }


def collect_frontend(
    raw_dir: Path,
    source_report_dir: Path,
    report_dir: Path,
    component_names: list[str] | None = None,
) -> dict:
    try:
        summary_file = source_report_dir / "coverage-summary.json"
        if not summary_file.is_file():
            raw_file = raw_dir / "out.json"
            if raw_file.is_file():
                raw = json.loads(raw_file.read_text(encoding="utf-8"))
                if not isinstance(raw, dict) or not raw:
                    raise CoverageError("Frontend coverage is empty. Start Vite with VITE_COVERAGE=true.")
            raise CoverageError("Frontend coverage summary was not generated. Start Vite with VITE_COVERAGE=true.")
        summary = json.loads(summary_file.read_text(encoding="utf-8"))
        total = summary["total"]
        overall = {
            "files": sum(1 for k in summary if k != "total"),
            **{
                name: _percentage(total[name]["covered"], total[name]["total"])
                for name in ("statements", "functions", "branches", "lines")
            },
        }
        if not overall["statements"]["total"]:
            raise CoverageError("Frontend coverage contains no measured statements.")
        if not (source_report_dir / "index.html").is_file():
            raise CoverageError("Frontend HTML coverage report was not generated.")
        includes, excludes = _merged_scope(
            component_names or [], "fe_cov_include", "fe_cov_exclude"
        )
        scoped = _aggregate_frontend(summary, includes, excludes) if includes else None
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise CoverageError(f"Could not read frontend coverage: {exc}") from exc
    destination = report_dir / "frontend-coverage"
    shutil.copytree(source_report_dir, destination, dirs_exist_ok=True)
    return {
        "statements": overall["statements"],
        "functions": overall["functions"],
        "branches": overall["branches"],
        "lines": overall["lines"],
        "overall": overall,
        "scoped": scoped,
        "scope": "Instrumented frontend modules loaded during this run; scoped rows filter to modules owned by the executed spec(s).",
        "html_report": _rel_report_path(destination / "index.html"),
        "json_report": _rel_report_path(destination / "coverage-summary.json"),
    }


def merge_frontend_raw_files(
    raw_files: list[Path],
    report_dir: Path,
    component_names: list[str] | None = None,
) -> dict:
    valid_files: list[Path] = []
    for raw_file in raw_files:
        if not raw_file.is_file():
            continue
        try:
            parsed = json.loads(raw_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(parsed, dict) and parsed:
            valid_files.append(raw_file)
    if not valid_files:
        raise CoverageError("Frontend coverage contains no measured statements.")

    node = shutil.which("node")
    nyc_bin = E2E_DIR / "node_modules" / "nyc" / "bin" / "nyc.js"
    if not node or not nyc_bin.is_file():
        raise CoverageError("Node.js or e2e/node_modules/nyc is missing.")

    with tempfile.TemporaryDirectory(prefix="uniflow-fe-merge-") as tmp:
        tmp_path = Path(tmp)
        tmp_raw = tmp_path / "raw"
        tmp_report = tmp_path / "report"
        tmp_raw.mkdir(parents=True, exist_ok=True)
        for idx, src in enumerate(valid_files):
            shutil.copy2(src, tmp_raw / f"spec-{idx}.json")
        try:
            subprocess.run(
                [
                    node,
                    str(nyc_bin),
                    "report",
                    "--cwd",
                    str(ROOT / "src" / "frontend"),
                    "--temp-dir",
                    str(tmp_raw),
                    "--report-dir",
                    str(tmp_report),
                    "--reporter",
                    "json-summary",
                    "--reporter",
                    "html",
                ],
                cwd=E2E_DIR,
                capture_output=True,
                text=True,
                check=True,
            )
        except subprocess.CalledProcessError as exc:
            detail = exc.stderr.strip() or exc.stdout.strip() or f"exit code {exc.returncode}"
            raise CoverageError(f"nyc report failed while merging frontend coverage: {detail}") from exc
        return collect_frontend(tmp_raw, tmp_report, report_dir, component_names)
