"""Publication-grade exporters (Markdown, DOCX, PDF) for Final Performance Reports.

All three formats are generated with Python stdlib only (no external PDF/DOCX packages)
and render the finalized manager report, calibrated task evidence, and KPI summary
without leaking self-review or peer-review content.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
import io
import os
import re
import struct
import zipfile
from typing import Any, Optional
from xml.sax.saxutils import escape as xml_escape
import zlib


RATING_LABELS: dict[int, str] = {
    1: "Needs Improvement",
    2: "Developing",
    3: "Meets Expectations",
    4: "Exceeds Expectations",
    5: "Outstanding",
}

WEIGHT_POINTS: dict[str, int] = {
    "light": 1,
    "normal": 2,
    "heavy": 3,
}

_MONTH_ABBR = (
    "",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)


@dataclass(frozen=True)
class ExportTaskRow:
    title: str
    status: str
    weight_label: str
    deadline: str
    completion_time: str
    manager_review: str


@dataclass(frozen=True)
class FinalReportExportData:
    reviewee_name: str
    reviewee_role: str
    cycle_name: str
    cycle_period: str
    cycle_deadline: str
    is_published: bool
    final_rating: Optional[int]
    rating_label: str
    completion: str
    on_time: str
    calibrated_points: int
    tasks: list[ExportTaskRow]
    evaluation_markdown: str
    exported_date: str


def _format_single_date(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return "—"
    # ISO YYYY-MM-DD (optionally with time)
    m_iso = re.match(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?", text)
    if m_iso:
        year, month, day = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31:
            base = f"{_MONTH_ABBR[month]} {day}, {year}"
            return f"{base} · {m_iso.group(4)}" if m_iso.group(4) else base
    # DD/MM/YYYY
    m_dmy = re.match(r"^(\d{2})/(\d{2})/(\d{4})$", text)
    if m_dmy:
        day, month, year = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31:
            return f"{_MONTH_ABBR[month]} {day}, {year}"
    return text


def _format_time_span(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return "—"
    parts = re.split(r"\s*[–—-]\s+", text, maxsplit=1)
    if len(parts) != 2:
        parts = re.split(r"\s+to\s+", text, maxsplit=1, flags=re.IGNORECASE)
    if len(parts) == 2:
        return f"{_format_single_date(parts[0])} – {_format_single_date(parts[1])}"
    return _format_single_date(text)


def _format_weight_label(
    status: str,
    manager_weight: str,
    self_weight: str,
    self_weight_reviewed: bool,
    is_manager_reviewee: bool,
) -> str:
    if status == "Pending":
        return "0 pts (Pending)"
    mgr_key = (manager_weight or "normal").strip().lower()
    mgr_pts = WEIGHT_POINTS.get(mgr_key, 2)
    mgr_unit = "pt" if mgr_pts == 1 else "pts"
    label = f"{mgr_key.capitalize()} ({mgr_pts} {mgr_unit})"
    if not is_manager_reviewee and self_weight_reviewed:
        self_key = (self_weight or "normal").strip().lower()
        if self_key != mgr_key:
            self_pts = WEIGHT_POINTS.get(self_key, 2)
            self_unit = "pt" if self_pts == 1 else "pts"
            label += f" · Self: {self_pts} {self_unit}"
    return label


def build_final_report_data(snapshot: Any, reviewee: Any) -> FinalReportExportData:
    """Build a normalized, presentation-ready data model for Final Report export."""
    is_manager_reviewee = (getattr(reviewee, "role", "") or "").strip().lower() == "manager"
    tasks_raw = list(getattr(reviewee, "tasks", []) or [])

    if tasks_raw:
        calibrated_points = sum(
            WEIGHT_POINTS.get((getattr(t, "managerWeight", "normal") or "normal").lower(), 2)
            for t in tasks_raw
            if getattr(t, "status", "") != "Pending"
        )
    else:
        calibrated_points = int(getattr(reviewee, "defaultPoints", 0) or 0)

    task_rows: list[ExportTaskRow] = []
    for t in tasks_raw:
        status_str = str(getattr(t, "status", "") or "Pending")
        weight_str = _format_weight_label(
            status=status_str,
            manager_weight=str(getattr(t, "managerWeight", "normal") or "normal"),
            self_weight=str(getattr(t, "selfWeight", "normal") or "normal"),
            self_weight_reviewed=bool(getattr(t, "selfWeightReviewed", False)),
            is_manager_reviewee=is_manager_reviewee,
        )
        task_rows.append(
            ExportTaskRow(
                title=str(getattr(t, "title", "") or "Untitled task"),
                status=status_str,
                weight_label=weight_str,
                deadline=str(getattr(t, "deadline", "") or "—"),
                completion_time=str(getattr(t, "completionTime", "") or "—"),
                manager_review=str(getattr(t, "managerReview", "") or "—").strip() or "—",
            )
        )

    final_rating = getattr(reviewee, "finalRating", None)
    if final_rating is not None:
        rating_int = int(final_rating)
        rating_label = RATING_LABELS.get(rating_int, "")
    else:
        rating_int = None
        rating_label = "Draft (Unpublished)"

    stats = getattr(reviewee, "stats", None)
    completion = str(getattr(stats, "completion", "0%") or "0%")
    on_time = str(getattr(stats, "onTime", "N/A") or "N/A")

    cycle = snapshot.cycle
    return FinalReportExportData(
        reviewee_name=str(getattr(reviewee, "name", "") or "Member"),
        reviewee_role="Manager" if is_manager_reviewee else "Member",
        cycle_name=str(getattr(cycle, "name", "") or "Performance Cycle"),
        cycle_period=_format_time_span(str(getattr(cycle, "timeSpan", "") or "")),
        cycle_deadline=_format_single_date(str(getattr(cycle, "deadline", "") or "")),
        is_published=bool(getattr(reviewee, "isCalibrated", False)),
        final_rating=rating_int,
        rating_label=rating_label,
        completion=completion,
        on_time=on_time,
        calibrated_points=calibrated_points,
        tasks=task_rows,
        evaluation_markdown=str(getattr(reviewee, "managerReportMarkdown", "") or "").strip(),
        exported_date=datetime.now().strftime("%b %d, %Y"),
    )


# ---------------------------------------------------------------------------
# Lightweight Markdown parser (blocks + inline runs) for DOCX & PDF rendering
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class InlineRun:
    text: str
    bold: bool = False
    italic: bool = False
    code: bool = False


@dataclass(frozen=True)
class MdBlock:
    kind: str  # "h1" | "h2" | "h3" | "bullet" | "ordered" | "quote" | "hr" | "paragraph"
    runs: list[InlineRun]
    prefix: str = ""


_INLINE_TOKEN_RE = re.compile(
    r"(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_)"
)


def parse_inline_markdown(text: str) -> list[InlineRun]:
    """Parse **bold**, *italic*, _italic_, and `code` spans into InlineRun tokens."""
    if not text:
        return []
    runs: list[InlineRun] = []
    pos = 0
    for m in _INLINE_TOKEN_RE.finditer(text):
        if m.start() > pos:
            runs.append(InlineRun(text=text[pos : m.start()]))
        token = m.group(0)
        if (token.startswith("**") and token.endswith("**")) or (
            token.startswith("__") and token.endswith("__")
        ):
            inner = token[2:-2]
            runs.append(InlineRun(text=inner, bold=True))
        elif token.startswith("`") and token.endswith("`"):
            runs.append(InlineRun(text=token[1:-1], code=True))
        elif (token.startswith("*") and token.endswith("*")) or (
            token.startswith("_") and token.endswith("_")
        ):
            runs.append(InlineRun(text=token[1:-1], italic=True))
        else:
            runs.append(InlineRun(text=token))
        pos = m.end()
    if pos < len(text):
        runs.append(InlineRun(text=text[pos:]))
    return runs


def parse_markdown_blocks(markdown_text: str) -> list[MdBlock]:
    """Convert Markdown text into structured blocks for DOCX and PDF rendering."""
    raw = (markdown_text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not raw:
        return [MdBlock(kind="paragraph", runs=[InlineRun("Not yet written.", italic=True)])]

    blocks: list[MdBlock] = []
    para_lines: list[str] = []

    def flush_paragraph() -> None:
        if para_lines:
            joined = " ".join(line.strip() for line in para_lines if line.strip())
            if joined:
                blocks.append(MdBlock(kind="paragraph", runs=parse_inline_markdown(joined)))
            para_lines.clear()

    for line in raw.split("\n"):
        stripped = line.strip()
        if not stripped:
            flush_paragraph()
            continue

        if re.match(r"^(-{3,}|\*{3,}|_{3,})$", stripped):
            flush_paragraph()
            blocks.append(MdBlock(kind="hr", runs=[]))
            continue

        m_head = re.match(r"^(#{1,3})\s+(.*)$", stripped)
        if m_head:
            flush_paragraph()
            level = len(m_head.group(1))
            blocks.append(
                MdBlock(
                    kind=f"h{level}",
                    runs=parse_inline_markdown(m_head.group(2).strip()),
                )
            )
            continue

        m_bullet = re.match(r"^[-*+]\s+(.*)$", stripped)
        if m_bullet:
            flush_paragraph()
            blocks.append(
                MdBlock(
                    kind="bullet",
                    runs=parse_inline_markdown(m_bullet.group(1).strip()),
                    prefix="•",
                )
            )
            continue

        m_ord = re.match(r"^(\d+\.)\s+(.*)$", stripped)
        if m_ord:
            flush_paragraph()
            blocks.append(
                MdBlock(
                    kind="ordered",
                    runs=parse_inline_markdown(m_ord.group(2).strip()),
                    prefix=m_ord.group(1),
                )
            )
            continue

        m_quote = re.match(r"^>\s?(.*)$", stripped)
        if m_quote:
            flush_paragraph()
            blocks.append(
                MdBlock(
                    kind="quote",
                    runs=parse_inline_markdown(m_quote.group(1).strip()),
                )
            )
            continue

        para_lines.append(stripped)

    flush_paragraph()
    return blocks


# ---------------------------------------------------------------------------
# 1. Markdown (.md) Exporter — Clean GFM
# ---------------------------------------------------------------------------


def _md_escape_cell(value: str) -> str:
    return (value or "—").replace("|", "\\|").replace("\r\n", " ").replace("\n", " ").strip() or "—"


def render_markdown_report(data: FinalReportExportData) -> bytes:
    """Render a clean, GitHub-Flavored Markdown final performance report."""
    rating_display = (
        f"**{data.final_rating}/5** — {data.rating_label}"
        if data.final_rating is not None
        else f"*{data.rating_label}*"
    )
    status_display = "Published" if data.is_published else "Draft"
    pts_unit = "pt" if data.calibrated_points == 1 else "pts"

    lines: list[str] = [
        f"# Final Performance Report — {data.reviewee_name}",
        "",
        f"- **Cycle:** {data.cycle_name}",
        f"- **Cycle Period:** {data.cycle_period}",
        f"- **Status:** {status_display}",
        f"- **Official Final Rating:** {rating_display}",
        "",
        "## Performance Summary",
        "",
        "| Completion | On-Time | Calibrated Points | Official Final Rating |",
        "| :---: | :---: | :---: | :---: |",
        f"| {data.completion} | {data.on_time} | {data.calibrated_points} {pts_unit} | {rating_display} |",
        "",
        "## Assigned Tasks",
        "",
    ]

    if data.tasks:
        lines.extend(
            [
                "| Task | Status | Calibrated Weight | Deadline | Completion Time | Manager Review |",
                "| :--- | :---: | :--- | :--- | :--- | :--- |",
            ]
        )
        for t in data.tasks:
            lines.append(
                "| "
                + " | ".join(
                    [
                        _md_escape_cell(t.title),
                        _md_escape_cell(t.status),
                        _md_escape_cell(t.weight_label),
                        _md_escape_cell(t.deadline),
                        _md_escape_cell(t.completion_time),
                        _md_escape_cell(t.manager_review),
                    ]
                )
                + " |"
            )
    else:
        lines.append("*No tasks recorded in this cycle.*")

    lines.extend(
        [
            "",
            "## Manager Evaluation",
            "",
            data.evaluation_markdown or "*Not yet written.*",
            "",
            "---",
            f"*Exported from UniFlow · {data.cycle_name} · {data.exported_date}*",
            "",
        ]
    )
    return "\n".join(lines).encode("utf-8")


# ---------------------------------------------------------------------------
# 2. Word (.docx) Exporter — Styled OOXML (pure stdlib zipfile)
# ---------------------------------------------------------------------------

_DOCX_FONT = "Calibri"
_COLOR_PRIMARY = "4361EE"
_COLOR_INK = "1B254B"
_COLOR_BODY = "334155"
_COLOR_MUTED = "64748B"
_COLOR_BORDER = "DCE2F0"
_COLOR_SURFACE = "F4F6FB"
_COLOR_HEADER_BG = "EEF1F8"
_COLOR_GREEN = "15803D"
_COLOR_AMBER = "B45309"


def _docx_run(
    text: str,
    *,
    size_hp: int = 21,
    color: str = _COLOR_BODY,
    bold: bool = False,
    italic: bool = False,
    font: str = _DOCX_FONT,
) -> str:
    rpr = [f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}"/>']
    if bold:
        rpr.append("<w:b/>")
    if italic:
        rpr.append("<w:i/>")
    rpr.append(f'<w:color w:val="{color}"/>')
    rpr.append(f'<w:sz w:val="{size_hp}"/>')
    rpr.append(f'<w:szCs w:val="{size_hp}"/>')
    return (
        f"<w:r><w:rPr>{''.join(rpr)}</w:rPr>"
        f'<w:t xml:space="preserve">{xml_escape(text)}</w:t></w:r>'
    )


def _docx_paragraph(
    runs_xml: str,
    *,
    space_before: int = 0,
    space_after: int = 100,
    line: int = 276,
    align: Optional[str] = None,
    left_indent: int = 0,
    hanging: int = 0,
    bottom_border_color: Optional[str] = None,
    bottom_border_sz: int = 6,
    shading: Optional[str] = None,
    keep_next: bool = False,
) -> str:
    ppr: list[str] = []
    if keep_next:
        ppr.append("<w:keepNext/>")
    if align:
        ppr.append(f'<w:jc w:val="{align}"/>')
    ppr.append(
        f'<w:spacing w:before="{space_before}" w:after="{space_after}" '
        f'w:line="{line}" w:lineRule="auto"/>'
    )
    if left_indent or hanging:
        ind_attrs = f'w:left="{left_indent}"'
        if hanging:
            ind_attrs += f' w:hanging="{hanging}"'
        ppr.append(f"<w:ind {ind_attrs}/>")
    if bottom_border_color:
        ppr.append(
            f'<w:pBdr><w:bottom w:val="single" w:sz="{bottom_border_sz}" '
            f'w:space="6" w:color="{bottom_border_color}"/></w:pBdr>'
        )
    if shading:
        ppr.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{shading}"/>')
    return f"<w:p><w:pPr>{''.join(ppr)}</w:pPr>{runs_xml}</w:p>"


def _docx_inline_runs(
    runs: list[InlineRun],
    *,
    size_hp: int = 21,
    color: str = _COLOR_BODY,
    force_bold: bool = False,
) -> str:
    parts: list[str] = []
    for r in runs:
        parts.append(
            _docx_run(
                r.text,
                size_hp=size_hp - 1 if r.code else size_hp,
                color=_COLOR_INK if (r.bold or force_bold or r.code) else color,
                bold=r.bold or force_bold,
                italic=r.italic,
                font="Consolas" if r.code else _DOCX_FONT,
            )
        )
    return "".join(parts)


def _docx_cell(
    inner_xml: str,
    *,
    width_dxa: int,
    fill: Optional[str] = None,
    pad_tb: int = 100,
    pad_lr: int = 130,
    valign: str = "center",
    border_color: str = _COLOR_BORDER,
) -> str:
    tcpr = [f'<w:tcW w:w="{width_dxa}" w:type="dxa"/>']
    tcpr.append(
        "<w:tcBorders>"
        f'<w:top w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:left w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:right w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        "</w:tcBorders>"
    )
    if fill:
        tcpr.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>')
    tcpr.append(
        "<w:tcMar>"
        f'<w:top w:w="{pad_tb}" w:type="dxa"/>'
        f'<w:left w:w="{pad_lr}" w:type="dxa"/>'
        f'<w:bottom w:w="{pad_tb}" w:type="dxa"/>'
        f'<w:right w:w="{pad_lr}" w:type="dxa"/>'
        "</w:tcMar>"
    )
    tcpr.append(f'<w:vAlign w:val="{valign}"/>')
    return f"<w:tc><w:tcPr>{''.join(tcpr)}</w:tcPr>{inner_xml}</w:tc>"


def _docx_table(rows_xml: list[str], col_widths: list[int]) -> str:
    total_w = sum(col_widths)
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in col_widths)
    tbl_pr = (
        "<w:tblPr>"
        f'<w:tblW w:w="{total_w}" w:type="dxa"/>'
        '<w:tblLayout w:type="fixed"/>'
        '<w:tblBorders>'
        f'<w:top w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        f'<w:left w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        f'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        f'<w:right w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        f'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="{_COLOR_BORDER}"/>'
        "</w:tblBorders>"
        "</w:tblPr>"
    )
    return f"<w:tbl>{tbl_pr}<w:tblGrid>{grid}</w:tblGrid>{''.join(rows_xml)}</w:tbl>"


def render_docx_report(data: FinalReportExportData) -> bytes:
    """Build a professionally styled .docx final performance report using stdlib zipfile."""
    # Content width = 12240 (8.5in) - 2 * 1080 (0.75in margins) = 10080 dxa
    content_w = 10080
    body_parts: list[str] = []

    # 1. Kicker + Title + Cycle subtitle (single title, no duplicate!)
    body_parts.append(
        _docx_paragraph(
            _docx_run("UNIFLOW  ·  FINAL PERFORMANCE REPORT", size_hp=17, color=_COLOR_PRIMARY, bold=True),
            space_before=0,
            space_after=40,
            keep_next=True,
        )
    )
    body_parts.append(
        _docx_paragraph(
            _docx_run(data.reviewee_name, size_hp=40, color=_COLOR_INK, bold=True),
            space_before=0,
            space_after=60,
            keep_next=True,
        )
    )
    meta_text = f"Cycle: {data.cycle_name}   ·   Period: {data.cycle_period}"
    body_parts.append(
        _docx_paragraph(
            _docx_run(meta_text, size_hp=19, color=_COLOR_MUTED),
            space_before=0,
            space_after=200,
            bottom_border_color=_COLOR_PRIMARY,
            bottom_border_sz=12,
        )
    )

    # 2. KPI Summary Row (4 cards)
    pts_unit = "pt" if data.calibrated_points == 1 else "pts"
    rating_main = f"{data.final_rating} / 5" if data.final_rating is not None else "Draft"
    rating_sub = data.rating_label if data.final_rating is not None else "Unpublished"
    kpi_items = [
        ("Completion", data.completion, None),
        ("On-Time", data.on_time, None),
        ("Calibrated Points", f"{data.calibrated_points} {pts_unit}", None),
        ("Official Final Rating", rating_main, rating_sub),
    ]
    kpi_w = [2160, 2160, 2400, 3360]
    kpi_cells: list[str] = []
    for (label, val, sub), w in zip(kpi_items, kpi_w):
        val_color = _COLOR_PRIMARY if label == "Official Final Rating" else _COLOR_INK
        cell_inner = _docx_paragraph(
            _docx_run(val, size_hp=28, color=val_color, bold=True),
            space_before=0,
            space_after=30,
            align="center",
        )
        if sub:
            cell_inner += _docx_paragraph(
                _docx_run(sub, size_hp=17, color=_COLOR_GREEN if data.final_rating and data.final_rating >= 4 else _COLOR_MUTED, bold=True),
                space_before=0,
                space_after=30,
                align="center",
            )
        cell_inner += _docx_paragraph(
            _docx_run(label, size_hp=17, color=_COLOR_MUTED),
            space_before=0,
            space_after=0,
            align="center",
        )
        kpi_cells.append(_docx_cell(cell_inner, width_dxa=w, fill=_COLOR_SURFACE, pad_tb=120, pad_lr=100))

    body_parts.append(_docx_table([f"<w:tr>{''.join(kpi_cells)}</w:tr>"], kpi_w))

    # 3. Assigned Tasks Section
    body_parts.append(
        _docx_paragraph(
            _docx_run(f"Assigned Tasks ({len(data.tasks)})", size_hp=26, color=_COLOR_INK, bold=True),
            space_before=280,
            space_after=120,
            bottom_border_color=_COLOR_BORDER,
            bottom_border_sz=6,
            keep_next=True,
        )
    )

    if data.tasks:
        task_w = [2500, 1080, 1500, 1450, 1550, 2000]  # sum = 10080
        headers = ["Task", "Status", "Calibrated Weight", "Deadline", "Completed", "Manager Review"]
        header_cells = [
            _docx_cell(
                _docx_paragraph(
                    _docx_run(h, size_hp=18, color=_COLOR_INK, bold=True),
                    space_before=0,
                    space_after=0,
                ),
                width_dxa=w,
                fill=_COLOR_HEADER_BG,
                pad_tb=90,
                pad_lr=100,
            )
            for h, w in zip(headers, task_w)
        ]
        table_rows = [f"<w:tr><w:trPr><w:tblHeader/></w:trPr>{''.join(header_cells)}</w:tr>"]

        for idx, t in enumerate(data.tasks):
            row_fill = _COLOR_SURFACE if idx % 2 == 1 else None
            status_color = (
                _COLOR_GREEN
                if t.status == "On-Time"
                else _COLOR_AMBER
                if t.status == "Late"
                else _COLOR_MUTED
            )
            row_vals = [
                (t.title, _COLOR_INK, True),
                (t.status, status_color, True),
                (t.weight_label, _COLOR_BODY, False),
                (t.deadline, _COLOR_MUTED, False),
                (t.completion_time, _COLOR_MUTED, False),
                (t.manager_review, _COLOR_BODY, False),
            ]
            cells = [
                _docx_cell(
                    _docx_paragraph(
                        _docx_run(text, size_hp=18, color=col, bold=is_b),
                        space_before=0,
                        space_after=0,
                        line=240,
                    ),
                    width_dxa=w,
                    fill=row_fill,
                    pad_tb=85,
                    pad_lr=100,
                    valign="top",
                )
                for (text, col, is_b), w in zip(row_vals, task_w)
            ]
            table_rows.append(f"<w:tr><w:trPr><w:cantSplit/></w:trPr>{''.join(cells)}</w:tr>")
        body_parts.append(_docx_table(table_rows, task_w))
    else:
        body_parts.append(
            _docx_paragraph(
                _docx_run("No tasks recorded in this cycle.", size_hp=20, color=_COLOR_MUTED, italic=True),
                space_before=40,
                space_after=120,
            )
        )

    # 4. Official Performance Evaluation (Markdown rendered cleanly)
    body_parts.append(
        _docx_paragraph(
            _docx_run("Official Performance Evaluation", size_hp=26, color=_COLOR_INK, bold=True),
            space_before=300,
            space_after=120,
            bottom_border_color=_COLOR_BORDER,
            bottom_border_sz=6,
            keep_next=True,
        )
    )

    for block in parse_markdown_blocks(data.evaluation_markdown):
        if block.kind == "h1":
            body_parts.append(
                _docx_paragraph(
                    _docx_inline_runs(block.runs, size_hp=26, color=_COLOR_INK, force_bold=True),
                    space_before=180,
                    space_after=80,
                    keep_next=True,
                )
            )
        elif block.kind == "h2":
            body_parts.append(
                _docx_paragraph(
                    _docx_inline_runs(block.runs, size_hp=23, color=_COLOR_PRIMARY, force_bold=True),
                    space_before=160,
                    space_after=70,
                    keep_next=True,
                )
            )
        elif block.kind == "h3":
            body_parts.append(
                _docx_paragraph(
                    _docx_inline_runs(block.runs, size_hp=21, color=_COLOR_INK, force_bold=True),
                    space_before=120,
                    space_after=60,
                    keep_next=True,
                )
            )
        elif block.kind in ("bullet", "ordered"):
            prefix_run = _docx_run(f"{block.prefix}  ", size_hp=20, color=_COLOR_PRIMARY, bold=True)
            body_parts.append(
                _docx_paragraph(
                    prefix_run + _docx_inline_runs(block.runs, size_hp=20, color=_COLOR_BODY),
                    space_before=20,
                    space_after=60,
                    left_indent=360,
                    hanging=220,
                )
            )
        elif block.kind == "quote":
            body_parts.append(
                _docx_paragraph(
                    _docx_inline_runs(block.runs, size_hp=20, color=_COLOR_MUTED),
                    space_before=60,
                    space_after=80,
                    left_indent=320,
                    shading=_COLOR_SURFACE,
                )
            )
        elif block.kind == "hr":
            body_parts.append(
                _docx_paragraph(
                    "",
                    space_before=80,
                    space_after=100,
                    bottom_border_color=_COLOR_BORDER,
                    bottom_border_sz=6,
                )
            )
        else:
            body_parts.append(
                _docx_paragraph(
                    _docx_inline_runs(block.runs, size_hp=20, color=_COLOR_BODY),
                    space_before=20,
                    space_after=100,
                )
            )

    # 5. Footer sign-off
    body_parts.append(
        _docx_paragraph(
            _docx_run(
                f"UniFlow  ·  {data.cycle_name}  ·  Exported {data.exported_date}",
                size_hp=17,
                color=_COLOR_MUTED,
            ),
            space_before=280,
            space_after=0,
            bottom_border_color=None,
        )
    )

    sect_pr = (
        '<w:sectPr>'
        '<w:pgSz w:w="12240" w:h="15840"/>'
        '<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" '
        'w:header="720" w:footer="720" w:gutter="0"/>'
        "</w:sectPr>"
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{''.join(body_parts)}{sect_pr}</w:body></w:document>"
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("word/document.xml", document_xml)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 3. PDF (.pdf) Exporter — Pure-stdlib Styled Vector + Unicode TrueType
# ---------------------------------------------------------------------------

_REGULAR_FONT_CANDIDATES = (
    r"C:\Windows\Fonts\segoeui.ttf",
    r"C:\Windows\Fonts\arial.ttf",
    r"C:\Windows\Fonts\calibri.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
)

_BOLD_FONT_CANDIDATES = (
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    r"C:\Windows\Fonts\calibrib.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
)


def _find_font_pair() -> tuple[Optional[str], Optional[str]]:
    reg = next((p for p in _REGULAR_FONT_CANDIDATES if os.path.isfile(p)), None)
    bold = next((p for p in _BOLD_FONT_CANDIDATES if os.path.isfile(p)), None)
    if reg and not bold:
        bold = reg
    return reg, bold


class _TrueTypeFont:
    """Minimal pure-stdlib TrueType parser for PDF Type0 / CIDFontType2 Identity-H."""

    def __init__(self, ttf_bytes: bytes, pdf_name: str) -> None:
        self.ttf_bytes = ttf_bytes
        self.pdf_name = pdf_name
        self.used_gids: dict[int, int] = {}

        num_tables = struct.unpack_from(">H", ttf_bytes, 4)[0]
        tables: dict[str, tuple[int, int]] = {}
        for i in range(num_tables):
            off = 12 + i * 16
            tag = ttf_bytes[off : off + 4].decode("ascii", "ignore")
            tbl_offset, tbl_length = struct.unpack_from(">II", ttf_bytes, off + 8)
            tables[tag] = (tbl_offset, tbl_length)

        head_off = tables["head"][0]
        units_per_em = struct.unpack_from(">H", ttf_bytes, head_off + 18)[0]
        x_min, y_min, x_max, y_max = struct.unpack_from(">hhhh", ttf_bytes, head_off + 36)

        hhea_off = tables["hhea"][0]
        ascent, descent = struct.unpack_from(">hh", ttf_bytes, hhea_off + 4)
        num_hmetrics = struct.unpack_from(">H", ttf_bytes, hhea_off + 34)[0]

        hmtx_off = tables["hmtx"][0]
        self.advance_widths = [
            struct.unpack_from(">H", ttf_bytes, hmtx_off + i * 4)[0]
            for i in range(num_hmetrics)
        ]

        cmap_off = tables["cmap"][0]
        cmap_num = struct.unpack_from(">H", ttf_bytes, cmap_off + 2)[0]
        subtable_off: Optional[int] = None
        for i in range(cmap_num):
            pid, eid, rel_off = struct.unpack_from(">HHI", ttf_bytes, cmap_off + 4 + i * 8)
            cand_off = cmap_off + rel_off
            fmt = struct.unpack_from(">H", ttf_bytes, cand_off)[0]
            if fmt == 4 and ((pid == 3 and eid in (1, 10)) or pid == 0):
                subtable_off = cand_off
                if pid == 3 and eid == 1:
                    break
        if subtable_off is None:
            raise ValueError("No Unicode cmap format 4 subtable found in font.")

        seg_count = struct.unpack_from(">H", ttf_bytes, subtable_off + 6)[0] // 2
        end_off = subtable_off + 14
        start_off = end_off + seg_count * 2 + 2
        delta_off = start_off + seg_count * 2
        range_off = delta_off + seg_count * 2

        self._seg_count = seg_count
        self._end_codes = struct.unpack_from(f">{seg_count}H", ttf_bytes, end_off)
        self._start_codes = struct.unpack_from(f">{seg_count}H", ttf_bytes, start_off)
        self._id_deltas = struct.unpack_from(f">{seg_count}h", ttf_bytes, delta_off)
        self._id_range_offsets = struct.unpack_from(f">{seg_count}H", ttf_bytes, range_off)
        self._range_off = range_off

        self.scale = 1000.0 / float(units_per_em)
        self.bbox = [
            round(x_min * self.scale),
            round(y_min * self.scale),
            round(x_max * self.scale),
            round(y_max * self.scale),
        ]
        self.ascent = round(ascent * self.scale)
        self.descent = round(descent * self.scale)
        self._gid_cache: dict[int, int] = {}

    def char_to_gid(self, code: int) -> int:
        cached = self._gid_cache.get(code)
        if cached is not None:
            return cached
        gid = 0
        for i in range(self._seg_count):
            start_c = self._start_codes[i]
            end_c = self._end_codes[i]
            if start_c <= code <= end_c:
                ro = self._id_range_offsets[i]
                if ro == 0:
                    gid = (code + self._id_deltas[i]) & 0xFFFF
                else:
                    glyph_addr = self._range_off + i * 2 + ro + (code - start_c) * 2
                    raw_gid = struct.unpack_from(">H", self.ttf_bytes, glyph_addr)[0]
                    gid = 0 if raw_gid == 0 else (raw_gid + self._id_deltas[i]) & 0xFFFF
                break
        self._gid_cache[code] = gid
        return gid

    def measure(self, text: str, font_size: float) -> float:
        total = 0.0
        max_idx = len(self.advance_widths) - 1
        for ch in text:
            gid = self.char_to_gid(ord(ch))
            if gid == 0 and ch != " ":
                gid = self.char_to_gid(ord("?"))
            aw = self.advance_widths[min(gid, max_idx)] if self.advance_widths else 500
            total += aw * self.scale
        return total * font_size / 1000.0

    def encode_hex(self, text: str) -> str:
        hex_parts: list[str] = []
        for ch in text:
            code = ord(ch)
            gid = self.char_to_gid(code)
            if gid == 0 and ch != " ":
                gid = self.char_to_gid(ord("?"))
            self.used_gids.setdefault(gid, code)
            hex_parts.append(f"{gid:04X}")
        return f"<{''.join(hex_parts)}>"

    def append_pdf_objects(self, objects: list[bytes]) -> int:
        """Append FontFile2, Descriptor, CIDFont, ToUnicode, Type0 font; return Type0 obj id."""
        sorted_gids = sorted(self.used_gids.keys()) or [0]
        max_idx = len(self.advance_widths) - 1
        default_w = round(self.advance_widths[-1] * self.scale) if self.advance_widths else 500
        w_entries = [
            f"{gid} [{round(self.advance_widths[min(gid, max_idx)] * self.scale)}]"
            for gid in sorted_gids
        ]
        w_array = "[" + " ".join(w_entries) + "]"

        cmap_mappings = [
            f"<{gid:04X}> <{self.used_gids[gid]:04X}>"
            for gid in sorted_gids
            if gid in self.used_gids and self.used_gids[gid] <= 0xFFFF
        ]
        cmap_lines = [
            "/CIDInit /ProcSet findresource begin",
            "12 dict begin",
            "begincmap",
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
            "/CMapName /Adobe-Identity-UCS def",
            "/CMapType 2 def",
            "1 begincodespacerange",
            "<0000> <FFFF>",
            "endcodespacerange",
        ]
        for i in range(0, len(cmap_mappings), 100):
            chunk = cmap_mappings[i : i + 100]
            cmap_lines.append(f"{len(chunk)} beginbfchar")
            cmap_lines.extend(chunk)
            cmap_lines.append("endbfchar")
        cmap_lines.extend(
            ["endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"]
        )
        cmap_bytes = "\n".join(cmap_lines).encode("ascii")
        compressed_ttf = zlib.compress(self.ttf_bytes, level=6)

        font_file_id = len(objects) + 1
        objects.append(
            f"<< /Length {len(compressed_ttf)} /Length1 {len(self.ttf_bytes)} /Filter /FlateDecode >>\nstream\n".encode(
                "ascii"
            )
            + compressed_ttf
            + b"\nendstream"
        )

        descriptor_id = len(objects) + 1
        bx0, by0, bx1, by1 = self.bbox
        objects.append(
            (
                f"<< /Type /FontDescriptor /FontName /{self.pdf_name} /Flags 32 "
                f"/FontBBox [{bx0} {by0} {bx1} {by1}] /ItalicAngle 0 "
                f"/Ascent {self.ascent} /Descent {self.descent} /CapHeight {self.ascent} "
                f"/StemV 80 /FontFile2 {font_file_id} 0 R >>"
            ).encode("ascii")
        )

        cid_font_id = len(objects) + 1
        objects.append(
            (
                f"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /{self.pdf_name} "
                f"/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
                f"/FontDescriptor {descriptor_id} 0 R /DW {default_w} /W {w_array} "
                f"/CIDToGIDMap /Identity >>"
            ).encode("ascii")
        )

        to_unicode_id = len(objects) + 1
        objects.append(
            f"<< /Length {len(cmap_bytes)} >>\nstream\n".encode("ascii")
            + cmap_bytes
            + b"\nendstream"
        )

        type0_id = len(objects) + 1
        objects.append(
            (
                f"<< /Type /Font /Subtype /Type0 /BaseFont /{self.pdf_name} "
                f"/Encoding /Identity-H /DescendantFonts [{cid_font_id} 0 R] "
                f"/ToUnicode {to_unicode_id} 0 R >>"
            ).encode("ascii")
        )
        return type0_id


class _FallbackHelveticaFont:
    """Fallback Type1 Helvetica font when no system TTF is installed."""

    def __init__(self, base_font: str) -> None:
        self.base_font = base_font

    def measure(self, text: str, font_size: float) -> float:
        return len(text) * font_size * 0.52

    def encode_literal(self, text: str) -> str:
        safe = (
            text.replace("—", "-")
            .replace("–", "-")
            .replace("·", "-")
            .replace("•", "-")
            .encode("latin-1", "replace")
            .decode("latin-1")
            .replace("\\", "\\\\")
            .replace("(", "\\(")
            .replace(")", "\\)")
        )
        return f"({safe})"

    def append_pdf_objects(self, objects: list[bytes]) -> int:
        obj_id = len(objects) + 1
        objects.append(
            f"<< /Type /Font /Subtype /Type1 /BaseFont /{self.base_font} /Encoding /WinAnsiEncoding >>".encode("ascii")
        )
        return obj_id


def _hex_to_rgb(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def _assemble_pdf(objects: list[bytes]) -> bytes:
    pdf = io.BytesIO()
    pdf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []
    for idx, body in enumerate(objects, start=1):
        offsets.append(pdf.tell())
        pdf.write(f"{idx} 0 obj\n".encode("ascii"))
        pdf.write(body)
        if not body.endswith(b"\n"):
            pdf.write(b"\n")
        pdf.write(b"endobj\n")
    xref_pos = pdf.tell()
    pdf.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        pdf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return pdf.getvalue()


class _PdfCanvas:
    """Simple top-down coordinate PDF page layout engine (Letter 612x792pt)."""

    PAGE_W = 612.0
    PAGE_H = 792.0
    MARGIN_X = 48.0
    MARGIN_TOP = 46.0
    MARGIN_BOTTOM = 54.0

    def __init__(
        self,
        reg_font: _TrueTypeFont | _FallbackHelveticaFont,
        bold_font: _TrueTypeFont | _FallbackHelveticaFont,
    ) -> None:
        self.reg_font = reg_font
        self.bold_font = bold_font
        self.content_w = self.PAGE_W - 2 * self.MARGIN_X
        self.pages: list[list[str]] = [[]]
        self.y = self.MARGIN_TOP  # top-down y

    def _pdf_y(self, top_y: float) -> float:
        return self.PAGE_H - top_y

    def _font(self, bold: bool) -> _TrueTypeFont | _FallbackHelveticaFont:
        return self.bold_font if bold else self.reg_font

    def _encode(self, text: str, bold: bool) -> str:
        font = self._font(bold)
        if isinstance(font, _TrueTypeFont):
            return font.encode_hex(text)
        return font.encode_literal(text)

    def measure(self, text: str, size: float, bold: bool = False) -> float:
        return self._font(bold).measure(text, size)

    def new_page(self) -> None:
        self.pages.append([])
        self.y = self.MARGIN_TOP

    def ensure_space(self, needed_h: float) -> None:
        if self.y + needed_h > self.PAGE_H - self.MARGIN_BOTTOM:
            self.new_page()

    def fill_rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        *,
        fill: Optional[str] = None,
        stroke: Optional[str] = None,
        line_width: float = 0.6,
    ) -> None:
        ops: list[str] = ["q"]
        if fill:
            r, g, b = _hex_to_rgb(fill)
            ops.append(f"{r:.3f} {g:.3f} {b:.3f} rg")
        if stroke:
            r, g, b = _hex_to_rgb(stroke)
            ops.append(f"{r:.3f} {g:.3f} {b:.3f} RG {line_width:.2f} w")
        py = self._pdf_y(y + h)
        ops.append(f"{x:.2f} {py:.2f} {w:.2f} {h:.2f} re")
        if fill and stroke:
            ops.append("B")
        elif fill:
            ops.append("f")
        elif stroke:
            ops.append("S")
        ops.append("Q")
        self.pages[-1].append(" ".join(ops))

    def draw_line(
        self, x1: float, y1: float, x2: float, y2: float, color: str, width: float = 0.75
    ) -> None:
        r, g, b = _hex_to_rgb(color)
        py1, py2 = self._pdf_y(y1), self._pdf_y(y2)
        self.pages[-1].append(
            f"q {r:.3f} {g:.3f} {b:.3f} RG {width:.2f} w "
            f"{x1:.2f} {py1:.2f} m {x2:.2f} {py2:.2f} l S Q"
        )

    def draw_text(
        self,
        x: float,
        baseline_y: float,
        text: str,
        *,
        size: float = 9.5,
        color: str = _COLOR_BODY,
        bold: bool = False,
        align: str = "left",
        max_w: Optional[float] = None,
    ) -> None:
        if not text:
            return
        dx = x
        if align in ("center", "right") and max_w is not None:
            tw = self.measure(text, size, bold=bold)
            if align == "center":
                dx = x + max(0.0, (max_w - tw) / 2.0)
            else:
                dx = x + max(0.0, max_w - tw)
        r, g, b = _hex_to_rgb(color)
        fname = "/F2" if bold else "/F1"
        encoded = self._encode(text, bold=bold)
        py = self._pdf_y(baseline_y)
        self.pages[-1].append(
            f"BT {r:.3f} {g:.3f} {b:.3f} rg {fname} {size:.2f} Tf "
            f"1 0 0 1 {dx:.2f} {py:.2f} Tm {encoded} Tj ET"
        )

    def wrap_text(self, text: str, max_w: float, size: float, bold: bool = False) -> list[str]:
        if not text:
            return [""]
        result: list[str] = []
        for para in text.splitlines() or [""]:
            words = para.split(" ")
            current = ""
            for word in words:
                cand = f"{current} {word}".strip() if current else word
                if self.measure(cand, size, bold=bold) <= max_w:
                    current = cand
                else:
                    if current:
                        result.append(current)
                    # Break very long words if needed
                    if self.measure(word, size, bold=bold) > max_w:
                        chunk = ""
                        for ch in word:
                            if self.measure(chunk + ch, size, bold=bold) <= max_w or not chunk:
                                chunk += ch
                            else:
                                result.append(chunk)
                                chunk = ch
                        current = chunk
                    else:
                        current = word
            result.append(current)
        return result or [""]

    def draw_rich_runs(
        self,
        runs: list[InlineRun],
        *,
        x: float,
        max_w: float,
        size: float = 9.5,
        line_h: float = 14.0,
        color: str = _COLOR_BODY,
        force_bold: bool = False,
    ) -> None:
        """Word-wrap mixed bold/regular inline runs and draw them line by line."""
        # Tokenize into (word_text, is_bold, color) pieces
        tokens: list[tuple[str, bool, str]] = []
        for run in runs:
            is_b = run.bold or force_bold
            run_col = _COLOR_INK if (is_b or run.code) else color
            parts = re.split(r"(\s+)", run.text)
            for p in parts:
                if p:
                    tokens.append((p, is_b, run_col))

        lines: list[list[tuple[str, bool, str]]] = [[]]
        line_w = 0.0
        for tok_text, is_b, tok_col in tokens:
            if not lines[-1] and tok_text.isspace():
                continue
            tw = self.measure(tok_text, size, bold=is_b)
            if line_w + tw <= max_w or not lines[-1]:
                lines[-1].append((tok_text, is_b, tok_col))
                line_w += tw
            else:
                if tok_text.isspace():
                    continue
                lines.append([(tok_text, is_b, tok_col)])
                line_w = tw

        for line_tokens in lines:
            self.ensure_space(line_h)
            cx = x
            baseline = self.y + size
            for tok_text, is_b, tok_col in line_tokens:
                self.draw_text(cx, baseline, tok_text, size=size, color=tok_col, bold=is_b)
                cx += self.measure(tok_text, size, bold=is_b)
            self.y += line_h

    def finish(self, footer_left: str) -> bytes:
        total_pages = len(self.pages)
        footer_y = self.PAGE_H - 28.0
        for idx, page_ops in enumerate(self.pages, start=1):
            # Subtle footer line + page numbering
            r, g, b = _hex_to_rgb(_COLOR_BORDER)
            py_line = self._pdf_y(footer_y - 12.0)
            page_ops.append(
                f"q {r:.3f} {g:.3f} {b:.3f} RG 0.5 w "
                f"{self.MARGIN_X:.2f} {py_line:.2f} m "
                f"{self.PAGE_W - self.MARGIN_X:.2f} {py_line:.2f} l S Q"
            )
            rm, gm, bm = _hex_to_rgb(_COLOR_MUTED)
            py_txt = self._pdf_y(footer_y)
            left_enc = self._encode(footer_left, bold=False)
            right_txt = f"Page {idx} of {total_pages}"
            right_w = self.measure(right_txt, 8.0, bold=False)
            right_x = self.PAGE_W - self.MARGIN_X - right_w
            right_enc = self._encode(right_txt, bold=False)
            page_ops.append(
                f"BT {rm:.3f} {gm:.3f} {bm:.3f} rg /F1 8.00 Tf "
                f"1 0 0 1 {self.MARGIN_X:.2f} {py_txt:.2f} Tm {left_enc} Tj ET"
            )
            page_ops.append(
                f"BT {rm:.3f} {gm:.3f} {bm:.3f} rg /F1 8.00 Tf "
                f"1 0 0 1 {right_x:.2f} {py_txt:.2f} Tm {right_enc} Tj ET"
            )

        objects: list[bytes] = [b"", b""]  # 1: Catalog, 2: Pages
        f1_id = self.reg_font.append_pdf_objects(objects)
        if self.bold_font is self.reg_font:
            f2_id = f1_id
        else:
            f2_id = self.bold_font.append_pdf_objects(objects)

        page_ids: list[int] = []
        for page_ops in self.pages:
            # Helvetica literals may contain Latin-1 bytes. Embedded TTF uses ASCII hex.
            stream_data = "\n".join(page_ops).encode("latin-1")
            compressed = zlib.compress(stream_data, level=6)
            content_id = len(objects) + 1
            objects.append(
                f"<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode("ascii")
                + compressed
                + b"\nendstream"
            )
            page_id = len(objects) + 1
            objects.append(
                (
                    f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {int(self.PAGE_W)} {int(self.PAGE_H)}] "
                    f"/Contents {content_id} 0 R "
                    f"/Resources << /Font << /F1 {f1_id} 0 R /F2 {f2_id} 0 R >> >> >>"
                ).encode("ascii")
            )
            page_ids.append(page_id)

        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
        objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
        return _assemble_pdf(objects)


def render_pdf_report(data: FinalReportExportData) -> bytes:
    """Build a styled, Unicode-capable PDF 1.4 final performance report."""
    reg_path, bold_path = _find_font_pair()
    reg_font: _TrueTypeFont | _FallbackHelveticaFont
    bold_font: _TrueTypeFont | _FallbackHelveticaFont
    if reg_path:
        try:
            with open(reg_path, "rb") as f:
                reg_font = _TrueTypeFont(f.read(), "UniFlowSans")
            if bold_path and bold_path != reg_path:
                with open(bold_path, "rb") as f:
                    bold_font = _TrueTypeFont(f.read(), "UniFlowSansBold")
            else:
                bold_font = reg_font
        except Exception:
            reg_font = _FallbackHelveticaFont("Helvetica")
            bold_font = _FallbackHelveticaFont("Helvetica-Bold")
    else:
        reg_font = _FallbackHelveticaFont("Helvetica")
        bold_font = _FallbackHelveticaFont("Helvetica-Bold")

    c = _PdfCanvas(reg_font, bold_font)
    x0 = c.MARGIN_X
    cw = c.content_w

    # Top brand accent bar
    c.fill_rect(0, 0, c.PAGE_W, 4.0, fill=_COLOR_PRIMARY)

    # 1. Header block
    c.draw_text(
        x0,
        c.y + 8.5,
        "UNIFLOW  ·  FINAL PERFORMANCE REPORT",
        size=8.5,
        color=_COLOR_PRIMARY,
        bold=True,
    )
    c.y += 16.0
    c.draw_text(x0, c.y + 18.0, data.reviewee_name, size=19.0, color=_COLOR_INK, bold=True)
    c.y += 26.0
    c.draw_text(
        x0,
        c.y + 9.0,
        f"Cycle: {data.cycle_name}   ·   Period: {data.cycle_period}",
        size=9.2,
        color=_COLOR_MUTED,
    )
    c.y += 18.0
    c.draw_line(x0, c.y, x0 + cw, c.y, _COLOR_PRIMARY, width=1.2)
    c.y += 16.0

    # 2. KPI Summary Cards (4 boxes)
    pts_unit = "pt" if data.calibrated_points == 1 else "pts"
    rating_main = f"{data.final_rating} / 5" if data.final_rating is not None else "Draft"
    rating_sub = data.rating_label if data.final_rating is not None else "Unpublished"
    kpi_specs = [
        ("Completion", data.completion, None, 108.0),
        ("On-Time", data.on_time, None, 108.0),
        ("Calibrated Points", f"{data.calibrated_points} {pts_unit}", None, 124.0),
        ("Official Final Rating", rating_main, rating_sub, cw - 108.0 - 108.0 - 124.0 - 24.0),
    ]
    box_h = 54.0
    cx = x0
    for label, val, sub, bw in kpi_specs:
        c.fill_rect(cx, c.y, bw, box_h, fill=_COLOR_SURFACE, stroke=_COLOR_BORDER, line_width=0.7)
        val_col = _COLOR_PRIMARY if label == "Official Final Rating" else _COLOR_INK
        if sub:
            c.draw_text(cx, c.y + 20.0, val, size=13.5, color=val_col, bold=True, align="center", max_w=bw)
            sub_col = _COLOR_GREEN if (data.final_rating and data.final_rating >= 4) else _COLOR_MUTED
            c.draw_text(cx, c.y + 33.0, sub, size=8.0, color=sub_col, bold=True, align="center", max_w=bw)
            c.draw_text(cx, c.y + 45.5, label, size=7.8, color=_COLOR_MUTED, align="center", max_w=bw)
        else:
            c.draw_text(cx, c.y + 24.0, val, size=14.0, color=val_col, bold=True, align="center", max_w=bw)
            c.draw_text(cx, c.y + 42.0, label, size=8.0, color=_COLOR_MUTED, align="center", max_w=bw)
        cx += bw + 8.0
    c.y += box_h + 22.0

    # 3. Assigned Tasks Table
    c.ensure_space(60.0)
    c.draw_text(
        x0,
        c.y + 12.0,
        f"Assigned Tasks ({len(data.tasks)})",
        size=12.5,
        color=_COLOR_INK,
        bold=True,
    )
    c.y += 18.0
    c.draw_line(x0, c.y, x0 + cw, c.y, _COLOR_BORDER, width=0.8)
    c.y += 10.0

    if data.tasks:
        col_widths = [132.0, 56.0, 82.0, 74.0, 78.0, cw - 132.0 - 56.0 - 82.0 - 74.0 - 78.0]
        headers = ["Task", "Status", "Weight", "Deadline", "Completed", "Manager Review"]

        def draw_table_header() -> None:
            hh = 22.0
            c.ensure_space(hh + 24.0)
            c.fill_rect(x0, c.y, cw, hh, fill=_COLOR_HEADER_BG, stroke=_COLOR_BORDER, line_width=0.6)
            hx = x0
            for h_text, col_w in zip(headers, col_widths):
                c.draw_text(hx + 5.0, c.y + 14.5, h_text, size=8.2, color=_COLOR_INK, bold=True)
                hx += col_w
            c.y += hh

        draw_table_header()

        for idx, t in enumerate(data.tasks):
            cell_texts = [
                (t.title, _COLOR_INK, True),
                (
                    t.status,
                    _COLOR_GREEN if t.status == "On-Time" else _COLOR_AMBER if t.status == "Late" else _COLOR_MUTED,
                    True,
                ),
                (t.weight_label, _COLOR_BODY, False),
                (t.deadline, _COLOR_MUTED, False),
                (t.completion_time, _COLOR_MUTED, False),
                (t.manager_review, _COLOR_BODY, False),
            ]
            wrapped_cols = [
                c.wrap_text(txt, col_w - 10.0, 8.2, bold=is_b)
                for (txt, _, is_b), col_w in zip(cell_texts, col_widths)
            ]
            max_lines = max(len(w) for w in wrapped_cols)
            row_h = max(22.0, max_lines * 11.0 + 10.0)
            if c.y + row_h > c.PAGE_H - c.MARGIN_BOTTOM:
                c.new_page()
                draw_table_header()

            row_fill = _COLOR_SURFACE if idx % 2 == 1 else "FFFFFF"
            c.fill_rect(x0, c.y, cw, row_h, fill=row_fill, stroke=_COLOR_BORDER, line_width=0.5)
            rx = x0
            for lines_in_cell, (_, col_color, is_b), col_w in zip(wrapped_cols, cell_texts, col_widths):
                ty = c.y + 13.0
                for ln in lines_in_cell:
                    c.draw_text(rx + 5.0, ty, ln, size=8.2, color=col_color, bold=is_b)
                    ty += 11.0
                rx += col_w
            c.y += row_h
        c.y += 18.0
    else:
        c.draw_text(x0, c.y + 10.0, "No tasks recorded in this cycle.", size=9.2, color=_COLOR_MUTED)
        c.y += 24.0

    # 4. Official Performance Evaluation
    c.ensure_space(48.0)
    c.draw_text(
        x0,
        c.y + 12.0,
        "Official Performance Evaluation",
        size=12.5,
        color=_COLOR_INK,
        bold=True,
    )
    c.y += 18.0
    c.draw_line(x0, c.y, x0 + cw, c.y, _COLOR_BORDER, width=0.8)
    c.y += 12.0

    for block in parse_markdown_blocks(data.evaluation_markdown):
        if block.kind == "h1":
            c.y += 4.0
            c.draw_rich_runs(block.runs, x=x0, max_w=cw, size=12.0, line_h=17.0, color=_COLOR_INK, force_bold=True)
            c.y += 3.0
        elif block.kind == "h2":
            c.y += 5.0
            c.draw_rich_runs(block.runs, x=x0, max_w=cw, size=11.0, line_h=16.0, color=_COLOR_PRIMARY, force_bold=True)
            c.y += 2.0
        elif block.kind == "h3":
            c.y += 3.0
            c.draw_rich_runs(block.runs, x=x0, max_w=cw, size=10.0, line_h=14.5, color=_COLOR_INK, force_bold=True)
            c.y += 2.0
        elif block.kind in ("bullet", "ordered"):
            c.ensure_space(15.0)
            c.draw_text(x0 + 6.0, c.y + 9.5, block.prefix, size=9.5, color=_COLOR_PRIMARY, bold=True)
            indent = 18.0 if block.kind == "bullet" else 24.0
            c.draw_rich_runs(block.runs, x=x0 + indent, max_w=cw - indent, size=9.5, line_h=14.0, color=_COLOR_BODY)
            c.y += 2.5
        elif block.kind == "quote":
            c.ensure_space(16.0)
            start_y = c.y
            c.draw_rich_runs(block.runs, x=x0 + 14.0, max_w=cw - 18.0, size=9.2, line_h=13.5, color=_COLOR_MUTED)
            c.draw_line(x0 + 4.0, start_y + 2.0, x0 + 4.0, c.y - 2.0, _COLOR_PRIMARY, width=1.8)
            c.y += 4.0
        elif block.kind == "hr":
            c.ensure_space(14.0)
            c.y += 5.0
            c.draw_line(x0, c.y, x0 + cw, c.y, _COLOR_BORDER, width=0.7)
            c.y += 8.0
        else:
            c.draw_rich_runs(block.runs, x=x0, max_w=cw, size=9.5, line_h=14.2, color=_COLOR_BODY)
            c.y += 5.0

    return c.finish(f"UniFlow  ·  {data.cycle_name}  ·  Exported {data.exported_date}")
