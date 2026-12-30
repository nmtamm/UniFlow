"""Instrumented backend launcher that acknowledges SIGUSR2 coverage saves."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

from coverage.cmdline import CoverageScript, main as coverage_main

ACK_FILE = os.environ.get("UNIFLOW_COVERAGE_ACK_FILE", "/tmp/uniflow-system-coverage.ack")

_orig_do_signal_save = CoverageScript.do_signal_save
_flush_seq = 0


def _do_signal_save_with_ack(self, signum, frame) -> None:
    """Save coverage data and atomically advance the ack sentinel file."""
    global _flush_seq
    _orig_do_signal_save(self, signum, frame)
    _flush_seq += 1
    ack_path = Path(ACK_FILE)
    tmp_path = ack_path.with_name(ack_path.name + ".tmp")
    tmp_path.write_text(f"{_flush_seq}:{time.time_ns()}\n", encoding="utf-8")
    os.replace(tmp_path, ack_path)


CoverageScript.do_signal_save = _do_signal_save_with_ack


def main(argv: list[str] | None = None) -> int:
    """Run coverage CLI with cwd on sys.path[0] so -m app.main resolves from /app."""
    cwd = os.getcwd()
    script_dir = str(Path(__file__).resolve().parent)
    if sys.path and sys.path[0] == script_dir:
        sys.path[0] = cwd
    elif not sys.path or sys.path[0] != cwd:
        sys.path.insert(0, cwd)

    rc = coverage_main(sys.argv[1:] if argv is None else argv)
    return int(rc or 0)


if __name__ == "__main__":
    raise SystemExit(main())
