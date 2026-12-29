"""Unit tests for Performance Review Final Report exporters (Markdown, DOCX, PDF & TTF)."""

from __future__ import annotations

import io
import os
import struct
import tempfile
import unittest
import zipfile
import zlib
from types import SimpleNamespace
from unittest.mock import patch

from app.services.performance_review import exporter


def _build_minimal_ttf(*, include_unicode_cmap: bool = True) -> bytes:
    """Build a valid minimal TrueType font bytes object in pure Python.

    Includes both cmap format 4 strategies:
    - Segment 0 (ASCII 0x20..0x7E): idRangeOffset == 0 (delta mapping)
    - Segment 1 (0x00A0..0x00B7): idRangeOffset != 0 (glyphIdArray lookup)
    - Segment 2 (0xFFFF..0xFFFF): sentinel terminator
    """
    head = bytearray(54)
    struct.pack_into(">H", head, 18, 1000)  # unitsPerEm
    struct.pack_into(">hhhh", head, 36, 0, -200, 800, 800)  # xMin,yMin,xMax,yMax

    hhea = bytearray(36)
    struct.pack_into(">hh", hhea, 4, 800, -200)  # ascent, descent
    num_hmetrics = 120
    struct.pack_into(">H", hhea, 34, num_hmetrics)

    hmtx = bytearray()
    for gid in range(num_hmetrics):
        aw = 500 + (gid % 5) * 20
        hmtx.extend(struct.pack(">Hh", aw, 0))

    # Build cmap format 4 subtable
    end_codes = [0x007E, 0x00B7, 0xFFFF]
    start_codes = [0x0020, 0x00A0, 0xFFFF]
    id_deltas = [1 - 0x0020, 0, 1]  # seg0 maps 0x20 -> gid 1; seg1 uses glyphIdArray
    # seg1 range_offset points from range_off + 2 (index 1) past remaining entries (2*2 bytes)
    # Distance from idRangeOffset[1] (offset 2 within range_off) to start of glyphIdArray (offset 6) = 4
    id_range_offsets = [0, 4, 0]
    seg_count = len(end_codes)
    glyph_ids = [0 if code == 0x00A5 else (97 + (code - 0x00A0) % 20) for code in range(0x00A0, 0x00B8)]

    fmt4 = bytearray()
    fmt4.extend(struct.pack(">HH", 4, 0))  # format, length (patched below)
    fmt4.extend(struct.pack(">H", 0))  # language
    fmt4.extend(struct.pack(">HHHH", seg_count * 2, 0, 0, 0))
    for ec in end_codes:
        fmt4.extend(struct.pack(">H", ec))
    fmt4.extend(struct.pack(">H", 0))  # reservedPad
    for sc in start_codes:
        fmt4.extend(struct.pack(">H", sc))
    for d in id_deltas:
        fmt4.extend(struct.pack(">h", d))
    for ro in id_range_offsets:
        fmt4.extend(struct.pack(">H", ro))
    for g in glyph_ids:
        fmt4.extend(struct.pack(">H", g))
    struct.pack_into(">H", fmt4, 2, len(fmt4))

    cmap = bytearray()
    if include_unicode_cmap:
        cmap.extend(struct.pack(">HH", 0, 2))  # version, numTables
        # Non-unicode table first to cover skipping branch
        cmap.extend(struct.pack(">HHI", 1, 0, 4 + 16))
        # Unicode BMP table (pid=3, eid=1)
        cmap.extend(struct.pack(">HHI", 3, 1, 4 + 16 + 4))
        cmap.extend(struct.pack(">HH", 0, 0))  # format 0 placeholder
        cmap.extend(fmt4)
    else:
        cmap.extend(struct.pack(">HH", 0, 1))
        cmap.extend(struct.pack(">HHI", 1, 0, 12))
        cmap.extend(struct.pack(">HH", 0, 0))

    tables = [
        (b"cmap", bytes(cmap)),
        (b"head", bytes(head)),
        (b"hhea", bytes(hhea)),
        (b"hmtx", bytes(hmtx)),
    ]
    out = bytearray(12 + 16 * len(tables))
    struct.pack_into(">IHHHH", out, 0, 0x00010000, len(tables), 0, 0, 0)
    offset = len(out)
    for idx, (tag, data) in enumerate(tables):
        entry_off = 12 + idx * 16
        out[entry_off : entry_off + 4] = tag
        struct.pack_into(">III", out, entry_off + 4, 0, offset, len(data))
        out.extend(data)
        pad = (4 - len(data) % 4) % 4
        out.extend(b"\x00" * pad)
        offset += len(data) + pad
    return bytes(out)


def _sample_snapshot(*, tasks=None, role="member", final_rating=4, is_calibrated=True, markdown=""):
    cycle = SimpleNamespace(
        name="Q4 2026 Review",
        timeSpan="2026-10-01 – 2026-12-31",
        deadline="2026-12-31 23:59",
    )
    stats = SimpleNamespace(completion="85%", onTime="90%")
    reviewee = SimpleNamespace(
        name="Alice Nguyen",
        role=role,
        defaultPoints=7,
        finalRating=final_rating,
        isCalibrated=is_calibrated,
        stats=stats,
        tasks=tasks if tasks is not None else [],
        managerReportMarkdown=markdown,
    )
    return SimpleNamespace(cycle=cycle), reviewee


def _sample_tasks():
    return [
        SimpleNamespace(
            title="Deliver authentication module",
            status="On-Time",
            managerWeight="heavy",
            selfWeight="normal",
            selfWeightReviewed=True,
            deadline="2026-11-15",
            completionTime="2026-11-14",
            managerReview="Strong security hygiene.",
        ),
        SimpleNamespace(
            title="Refactor legacy queue worker with superlongunbreakableidentifiernamefortestingwrapping",
            status="Late",
            managerWeight="normal",
            selfWeight="light",
            selfWeightReviewed=True,
            deadline="2026-12-01",
            completionTime="2026-12-03",
            managerReview="Delayed slightly due to infra changes.",
        ),
        SimpleNamespace(
            title="Draft Q1 roadmap",
            status="Pending",
            managerWeight="light",
            selfWeight="light",
            selfWeightReviewed=False,
            deadline="2026-12-28",
            completionTime="",
            managerReview="",
        ),
    ]


RICH_MARKDOWN = """
# Executive Overview
Strong quarter overall with **consistent** *delivery* and `clean` PRs.

## Key Achievements
- Shipped __feature flags__ on schedule
- Reduced `p95` latency by _30%_

### Next Quarter Priorities
1. Lead architecture design
2. Mentor junior engineers

> Consistently raises the engineering bar across the team.

---

Additional wrap text """ + " ".join(f"word{i}" for i in range(60))


class PerformanceReviewExporterUnitTests(unittest.TestCase):
    def test_date_span_and_weight_formatters(self):
        self.assertEqual(exporter._format_single_date(""), "—")
        self.assertEqual(exporter._format_single_date("2026-12-26 14:30"), "Dec 26, 2026 · 14:30")
        self.assertEqual(exporter._format_single_date("26/12/2026"), "Dec 26, 2026")
        self.assertEqual(exporter._format_single_date("not-a-date"), "not-a-date")

        self.assertEqual(exporter._format_time_span(""), "—")
        self.assertEqual(exporter._format_time_span("2026-10-01 to 2026-12-31"), "Oct 1, 2026 – Dec 31, 2026")
        self.assertEqual(exporter._format_time_span("2026-10-01"), "Oct 1, 2026")

        self.assertEqual(exporter._format_weight_label("Pending", "heavy", "light", True, False), "0 pts (Pending)")
        self.assertEqual(
            exporter._format_weight_label("On-Time", "heavy", "light", True, False),
            "Heavy (3 pts) · Self: 1 pt",
        )
        self.assertEqual(
            exporter._format_weight_label("On-Time", "light", "heavy", True, True),
            "Light (1 pt)",
        )

    def test_markdown_inline_and_block_parsing(self):
        self.assertEqual(exporter.parse_inline_markdown(""), [])
        runs = exporter.parse_inline_markdown("a **b** __c__ `d` *e* _f_ g")
        self.assertTrue(any(r.bold and r.text == "b" for r in runs))
        self.assertTrue(any(r.bold and r.text == "c" for r in runs))
        self.assertTrue(any(r.code and r.text == "d" for r in runs))
        self.assertTrue(any(r.italic and r.text == "e" for r in runs))
        self.assertTrue(any(r.italic and r.text == "f" for r in runs))
        self.assertEqual(runs[0].text, "a ")
        self.assertEqual(runs[-1].text, " g")

        empty_blocks = exporter.parse_markdown_blocks("   ")
        self.assertEqual(empty_blocks[0].kind, "paragraph")
        self.assertTrue(empty_blocks[0].runs[0].italic)

        blocks = exporter.parse_markdown_blocks(RICH_MARKDOWN)
        kinds = {b.kind for b in blocks}
        self.assertTrue({"h1", "h2", "h3", "bullet", "ordered", "quote", "hr", "paragraph"}.issubset(kinds))

    def test_markdown_and_docx_export_with_tasks_and_empty_variants(self):
        snap_empty, rev_empty = _sample_snapshot(tasks=[], final_rating=None, is_calibrated=False, markdown="")
        data_empty = exporter.build_final_report_data(snap_empty, rev_empty)
        self.assertEqual(data_empty.calibrated_points, 7)
        md_empty = exporter.render_markdown_report(data_empty).decode("utf-8")
        self.assertIn("No tasks recorded in this cycle.", md_empty)
        self.assertIn("Draft (Unpublished)", md_empty)

        docx_empty = exporter.render_docx_report(data_empty)
        with zipfile.ZipFile(io.BytesIO(docx_empty)) as zf:
            xml_empty = zf.read("word/document.xml").decode("utf-8")
        self.assertIn("No tasks recorded in this cycle.", xml_empty)

        snap_rich, rev_rich = _sample_snapshot(tasks=_sample_tasks(), final_rating=5, markdown=RICH_MARKDOWN)
        data_rich = exporter.build_final_report_data(snap_rich, rev_rich)
        md_rich = exporter.render_markdown_report(data_rich).decode("utf-8")
        self.assertIn("Deliver authentication module", md_rich)

        docx_rich = exporter.render_docx_report(data_rich)
        with zipfile.ZipFile(io.BytesIO(docx_rich)) as zf:
            xml_rich = zf.read("word/document.xml").decode("utf-8")
        self.assertIn("Key Achievements", xml_rich)
        self.assertIn("w:shd", xml_rich)
        self.assertIn("w:ind", xml_rich)

    def test_find_font_pair_falls_back_bold_to_regular(self):
        with tempfile.NamedTemporaryFile(suffix=".ttf", delete=False) as tf:
            reg_path = tf.name
        try:
            with (
                patch.object(exporter, "_REGULAR_FONT_CANDIDATES", (reg_path,)),
                patch.object(exporter, "_BOLD_FONT_CANDIDATES", ("/does/not/exist.ttf",)),
            ):
                self.assertEqual(exporter._find_font_pair(), (reg_path, reg_path))
        finally:
            os.unlink(reg_path)

    def test_truetype_font_parser_and_pdf_encoding(self):
        with self.assertRaises(ValueError):
            exporter._TrueTypeFont(_build_minimal_ttf(include_unicode_cmap=False), "BadFont")

        ttf = exporter._TrueTypeFont(_build_minimal_ttf(), "UniFlowSans")
        gid_a = ttf.char_to_gid(ord("A"))
        self.assertGreater(gid_a, 0)
        self.assertEqual(ttf.char_to_gid(ord("A")), gid_a)  # cache hit
        self.assertGreater(ttf.char_to_gid(0x00A1), 0)  # idRangeOffset != 0 branch
        self.assertEqual(ttf.char_to_gid(0x00A5), 0)  # raw_gid == 0 branch
        self.assertEqual(ttf.char_to_gid(0x4E2D), 0)  # unmapped char

        # Measure and encode including missing glyph fallback to '?'
        self.assertGreater(ttf.measure("A·中", 10.0), 0.0)
        encoded = ttf.encode_hex("A·中 ")
        self.assertTrue(encoded.startswith("<") and encoded.endswith(">"))
        objects: list[bytes] = [b"", b""]
        type0_id = ttf.append_pdf_objects(objects)
        self.assertEqual(type0_id, 7)
        self.assertIn(b"/CIDFontType2", objects[4])

    def test_pdf_without_system_fonts_preserves_latin1_in_page_stream(self):
        snap, rev = _sample_snapshot(markdown="Café: Đánh giá")
        data = exporter.build_final_report_data(snap, rev)
        with patch.object(exporter, "_find_font_pair", return_value=(None, None)):
            pdf = exporter.render_pdf_report(data)
        self.assertIn(b"/Encoding /WinAnsiEncoding", pdf)
        stream = pdf.split(b"stream\n", 1)[1]
        self.assertIn(b"Caf\xe9", zlib.decompress(stream))

    def test_render_pdf_report_truetype_and_helvetica_multipage(self):
        # Generate enough tasks & markdown blocks to force multi-page layout
        tasks = _sample_tasks() * 14
        snap, rev = _sample_snapshot(tasks=tasks, final_rating=5, markdown=RICH_MARKDOWN + "\n\n" + RICH_MARKDOWN)
        data = exporter.build_final_report_data(snap, rev)

        # 1. Embedded TrueType path (single reg==bold font branch + multi-page + stroke-only rect)
        with tempfile.NamedTemporaryFile(suffix=".ttf", delete=False) as tf:
            tf.write(_build_minimal_ttf())
            ttf_path = tf.name
        try:
            with patch.object(exporter, "_find_font_pair", return_value=(ttf_path, ttf_path)):
                pdf_ttf = exporter.render_pdf_report(data)
            self.assertTrue(pdf_ttf.startswith(b"%PDF-1.4"))
            self.assertIn(b"/Type0", pdf_ttf)
            self.assertIn(b"/Count 4", pdf_ttf)  # multi-page

            # 2. Separate bold font path
            with tempfile.NamedTemporaryFile(suffix=".ttf", delete=False) as tf2:
                tf2.write(_build_minimal_ttf())
                bold_path = tf2.name
            try:
                with patch.object(exporter, "_find_font_pair", return_value=(ttf_path, bold_path)):
                    pdf_two = exporter.render_pdf_report(data)
                self.assertIn(b"UniFlowSansBold", pdf_two)
            finally:
                os.unlink(bold_path)
        finally:
            os.unlink(ttf_path)

        # 3. Font load error falls back to Helvetica cleanly
        with patch.object(exporter, "_find_font_pair", return_value=("/missing/font.ttf", None)):
            pdf_fb = exporter.render_pdf_report(data)
        self.assertTrue(pdf_fb.startswith(b"%PDF-1.4"))
        self.assertIn(b"Helvetica", pdf_fb)

        # 4. Empty tasks + canvas helpers (empty text, right align, stroke-only rect, empty wrap)
        snap_e, rev_e = _sample_snapshot(tasks=[], final_rating=None, markdown="")
        pdf_empty = exporter.render_pdf_report(exporter.build_final_report_data(snap_e, rev_e))
        self.assertTrue(pdf_empty.startswith(b"%PDF-1.4"))

        fb = exporter._FallbackHelveticaFont("Helvetica")
        canvas = exporter._PdfCanvas(fb, fb)
        canvas.fill_rect(10, 10, 40, 20, stroke="#cccccc")
        canvas.draw_text(10, 20, "")
        canvas.draw_text(10, 20, "Right", align="right", max_w=100)
        self.assertEqual(canvas.wrap_text("", 100, 9), [""])
        canvas.draw_rich_runs([exporter.InlineRun("   "), exporter.InlineRun("word " * 40)], x=10, max_w=60)
        self.assertTrue(canvas.finish("footer").startswith(b"%PDF-1.4"))


if __name__ == "__main__":
    unittest.main()
