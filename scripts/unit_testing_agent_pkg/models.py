"""Dataclasses for test execution and coverage results."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class CoverageMetrics:
    statement_pct: float | None = None
    statement_detail: str = ""
    method_pct: float | None = None
    method_detail: str = ""
    branch_pct: float | None = None
    branch_detail: str = ""
    html_report: str = ""
    json_report: str = ""


@dataclass
class SuiteResult:
    name: str
    total: int = 0
    passed: int = 0
    failed: int = 0
    errored: int = 0
    skipped: int = 0
    duration_sec: float = 0.0
    exit_code: int = 0
    runner_error: str | None = None
    failed_cases: list[str] = field(default_factory=list)
    failed_details: dict[str, str] = field(default_factory=dict)
    coverage: CoverageMetrics | None = None
