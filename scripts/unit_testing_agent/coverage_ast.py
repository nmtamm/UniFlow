"""Python AST method coverage and coverage.py JSON parsing."""

from __future__ import annotations

import ast
import json
from pathlib import Path
from typing import Any

from .env import to_posix_path
from .models import CoverageMetrics


def _is_protocol_stub(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    """Detect empty Protocol / abstract stub methods whose body is just Pass or Ellipsis."""
    body = list(node.body)
    if (
        body
        and isinstance(body[0], ast.Expr)
        and isinstance(body[0].value, ast.Constant)
        and isinstance(body[0].value.value, str)
    ):
        body = body[1:]
    if not body:
        return True
    if len(body) == 1:
        stmt = body[0]
        if isinstance(stmt, ast.Pass):
            return True
        if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant) and stmt.value.value is ...:
            return True
    return False


def compute_python_method_coverage(cov_json: dict[str, Any], base_dir: Path) -> tuple[int, int, int, int]:
    """Compute (covered_methods, total_methods, covered_non_stub, total_non_stub) using AST."""
    files = cov_json.get("files", {})
    total_methods = 0
    covered_methods = 0
    total_non_stub = 0
    covered_non_stub = 0

    for rel_path, info in files.items():
        file_path = Path(rel_path)
        if not file_path.is_absolute():
            file_path = base_dir / rel_path
        if not file_path.is_file():
            continue
        try:
            tree = ast.parse(file_path.read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue

        executed = set(info.get("executed_lines", []))
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            start_line = node.lineno
            end_line = getattr(node, "end_lineno", start_line) or start_line
            is_cov = any(line in executed for line in range(start_line, end_line + 1))
            total_methods += 1
            if is_cov:
                covered_methods += 1
            if not _is_protocol_stub(node):
                total_non_stub += 1
                if is_cov:
                    covered_non_stub += 1

    return covered_methods, total_methods, covered_non_stub, total_non_stub


def parse_python_coverage_json(
    cov_json_file: Path,
    cov_html_dir: Path,
    base_dir: Path,
) -> CoverageMetrics | None:
    """Parse coverage.py JSON output and attach AST method coverage metrics."""
    if not cov_json_file.is_file():
        return None

    cov_data = json.loads(cov_json_file.read_text(encoding="utf-8"))
    totals = cov_data.get("totals", {})
    stmts = int(totals.get("num_statements", 0))
    cov_stmts = int(totals.get("covered_lines", 0))
    stmt_pct = round(
        float(totals.get("percent_statements_covered", totals.get("percent_covered", 0.0))),
        2,
    )

    branches = int(totals.get("num_branches", 0))
    cov_branches = int(totals.get("covered_branches", 0))
    branch_pct = round((cov_branches / branches) * 100.0, 2) if branches > 0 else None

    cov_m, tot_m, cov_ns, tot_ns = compute_python_method_coverage(cov_data, base_dir)
    method_pct = round((cov_m / tot_m) * 100.0, 2) if tot_m > 0 else None
    method_detail = f"{cov_m}/{tot_m}"
    if tot_ns != tot_m and tot_ns > 0:
        ns_pct = round((cov_ns / tot_ns) * 100.0, 2)
        method_detail += f" ({cov_ns}/{tot_ns} = {ns_pct:.2f}% excl. Protocol stubs)"

    return CoverageMetrics(
        statement_pct=stmt_pct,
        statement_detail=f"{cov_stmts}/{stmts}",
        method_pct=method_pct,
        method_detail=method_detail,
        branch_pct=branch_pct,
        branch_detail=f"{cov_branches}/{branches}" if branches > 0 else "N/A",
        html_report=to_posix_path(cov_html_dir / "index.html"),
        json_report=to_posix_path(cov_json_file),
    )
