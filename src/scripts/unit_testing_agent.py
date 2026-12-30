#!/usr/bin/env python3
"""Backwards-compatible CLI entrypoint for the UniFlow Automated Unit Testing Agent."""

from __future__ import annotations

import sys
from pathlib import Path

_SCRIPTS_DIR = str(Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

from unit_testing_agent_pkg.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
