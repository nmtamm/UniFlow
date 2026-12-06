"""Service layer for Performance Review (orchestration, AI drafting, and export)."""

from __future__ import annotations

import io
import logging
import os
import zipfile
from typing import Any, ContextManager, Optional, Protocol
from xml.sax.saxutils import escape as xml_escape
from fastapi import status
from ...schemas.performance_review import (
    AiReportRequest,
    AiReportResponse,
    CreateCycleRequest,
    CycleTrackingSnapshotResponse,
    PublishFinalReviewRequest,
    PublishReviewResponse,
    ResolveDeadlineRequest,
    ReviewCycleResponse,
    RevieweeProgressResponse,
    SendCycleReminderRequest,
    SendReminderResponse,
    SkipPendingRequest,
    UpdateTaskWeightRequest,
    UpdateWeightResponse,
    UpsertReviewReportRequest,
    UpsertReviewResponse,
)
from .repository import (
    WEIGHT_POINTS,
    PerformanceReviewError,
)
from ..database_services import DatabaseServices

logger = logging.getLogger(__name__)


class PerformanceReviewBackend(Protocol):
    """Persistence operations required by performance-review use cases."""

    def list_cycles(
        self, project_id: int, caller_id: int
    ) -> list[ReviewCycleResponse]: ...

    def create_cycle(
        self, project_id: int, caller_id: int, body: CreateCycleRequest
    ) -> ReviewCycleResponse: ...

    def resolve_deadline(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: ResolveDeadlineRequest,
    ) -> ReviewCycleResponse: ...

    def skip_pending(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: SkipPendingRequest,
    ) -> ReviewCycleResponse: ...

    def get_tracking(
        self, project_id: int, cycle_id: str, caller_id: int
    ) -> CycleTrackingSnapshotResponse: ...

    def send_reminders(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: SendCycleReminderRequest,
    ) -> SendReminderResponse: ...

    def update_task_weight(
        self,
        project_id: int,
        cycle_id: str,
        user_id: str,
        caller_id: int,
        body: UpdateTaskWeightRequest,
    ) -> UpdateWeightResponse: ...

    def upsert_review(
        self,
        project_id: int,
        cycle_id: str,
        kind: str,
        caller_id: int,
        body: UpsertReviewReportRequest,
    ) -> UpsertReviewResponse: ...

    def publish_final_review(
        self,
        project_id: int,
        cycle_id: str,
        user_id: str,
        caller_id: int,
        body: PublishFinalReviewRequest,
    ) -> PublishReviewResponse: ...

    def connection(self) -> ContextManager[Any]: ...

    def _require_project_role(
        self, cursor: Any, project_id: int, user_id: int
    ) -> str: ...


def _build_docx_bytes(title: str, lines: list[str]) -> bytes:
    """Build a minimal, standards-compliant .docx (OOXML) archive using stdlib zipfile."""
    paragraphs_xml = []
    paragraphs_xml.append(
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
        f'<w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>{xml_escape(title)}</w:t></w:r></w:p>'
    )
    for line in lines:
        stripped = line.rstrip()
        if not stripped:
            paragraphs_xml.append("<w:p/>")
            continue
        is_heading = stripped.startswith("#")
        text = stripped.lstrip("#").strip() if is_heading else stripped
        if is_heading:
            paragraphs_xml.append(
                '<w:p><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr>'
                f'<w:t xml:space="preserve">{xml_escape(text)}</w:t></w:r></w:p>'
            )
        else:
            paragraphs_xml.append(
                "<w:p><w:r>"
                f'<w:t xml:space="preserve">{xml_escape(text)}</w:t></w:r></w:p>'
            )

    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{''.join(paragraphs_xml)}<w:sectPr/></w:body></w:document>"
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


def _build_pdf_bytes(lines: list[str]) -> bytes:
    """Build a minimal valid single-page PDF 1.4 document with plain text lines."""
    safe_lines = [
        line.encode("latin-1", "replace")
        .decode("latin-1")
        .replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
        for line in lines[:48]
    ]
    stream_ops = ["BT", "/F1 10 Tf", "50 760 Td", "14 TL"]
    for line in safe_lines:
        stream_ops.append(f"({line}) Tj T*")
    stream_ops.append("ET")
    stream_data = "\n".join(stream_ops).encode("latin-1")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream_data)} >> stream\n".encode("ascii")
        + stream_data
        + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]

    pdf = io.BytesIO()
    pdf.write(b"%PDF-1.4\n")
    offsets = []
    for obj in objects:
        offsets.append(pdf.tell())
        pdf.write(obj)
    xref_pos = pdf.tell()
    pdf.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        pdf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.write(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return pdf.getvalue()


def _fallback_ai_markdown(
    reviewee: RevieweeProgressResponse,
    cycle_name: str,
    kind: str,
    mode: str,
    draft_text: str,
) -> str:
    if mode == "polish" and draft_text.strip():
        lines = [
            line.strip() for line in draft_text.strip().splitlines() if line.strip()
        ]
        polished = "\n\n".join(lines)
        if not polished.startswith("#"):
            header = {
                "self": "# Self-Review Performance Report",
                "peer": f"# Peer Review — {reviewee.name}",
                "manager": f"# Final Performance Evaluation — {reviewee.name}",
            }[kind]
            polished = f"{header}\n\n{polished}"
        return polished

    pts = sum(
        WEIGHT_POINTS[t.managerWeight if kind == "manager" else t.selfWeight]
        for t in reviewee.tasks
        if t.status != "Pending"
    )
    on_time = [t for t in reviewee.tasks if t.status == "On-Time"]
    late = [t for t in reviewee.tasks if t.status == "Late"]

    task_bullets = (
        "\n".join(
            f"- **{t.title}** ({t.status}, weight: `{t.managerWeight if kind == 'manager' else t.selfWeight}`)"
            + (f" — _{t.managerReview}_" if t.managerReview else "")
            for t in reviewee.tasks
        )
        or "- No project tasks recorded in this cycle window."
    )

    if kind == "self":
        return (
            f"# Self-Review — {cycle_name}\n\n"
            f"## Delivery Summary\n"
            f"- Completion rate: **{reviewee.stats.completion}** | On-time rate: **{reviewee.stats.onTime}**\n"
            f"- Calibrated scope points: **{pts} pts** across {reviewee.tasksCount} task(s)\n\n"
            f"## Key Deliverables\n{task_bullets}\n\n"
            f"## Reflection & Next Steps\n"
            f"- Delivered {len(on_time)} task(s) on time"
            + (f" and resolved {len(late)} late item(s)." if late else ".")
        )
    if kind == "peer":
        return (
            f"# Peer Review — {reviewee.name} ({cycle_name})\n\n"
            f"## Collaboration & Execution\n"
            f"- Observed {reviewee.tasksCount} tracked deliverable(s) with **{reviewee.stats.completion}** completion "
            f"and **{reviewee.stats.onTime}** on-time delivery.\n\n"
            f"## Evidence Highlights\n{task_bullets}\n\n"
            f"## Constructive Feedback\n"
            f"- Strengths: Consistent ownership of assigned deliverables.\n"
            f"- Growth area: Continue proactive handoffs and early risk flagging."
        )
    peer_notes = (
        "\n".join(
            f"- **{p.reviewerName}**: {'Submitted' if p.submitted else 'Pending'}"
            for p in reviewee.peerReports
        )
        or "- No peer reviews assigned."
    )
    return (
        f"# Final Performance Evaluation — {reviewee.name}\n"
        f"**Cycle:** {cycle_name}\n\n"
        f"## Quantitative Summary\n"
        f"- Completion Rate: **{reviewee.stats.completion}**\n"
        f"- On-Time Rate: **{reviewee.stats.onTime}**\n"
        f"- Calibrated Points: **{pts} pts** ({reviewee.tasksCount} tasks)\n\n"
        f"## Task Evidence\n{task_bullets}\n\n"
        f"## Peer Input Summary\n{peer_notes}\n\n"
        f"## Manager Assessment\n"
        f"- Overall execution aligns with cycle expectations. Continue building momentum on upcoming milestones."
    )


class PerformanceReviewService:
    def __init__(
        self,
        backend: Optional[PerformanceReviewBackend] = None,
        ai_client=None,
    ):
        self.database_services = DatabaseServices()
        self.backend = (
            backend
            if backend is not None
            else self.database_services.performance_review
        )
        self.ai_client = ai_client

    def require_manager(self, user_id: int, project_id: int) -> None:
        role = self.database_services.projects.get_role(user_id, project_id)
        if role.lower() != "manager":
            raise PerformanceReviewError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {user_id} is not a manager of project {project_id}.",
            )

    def list_cycles(self, project_id: int, caller_id: int) -> list[ReviewCycleResponse]:
        # Step 1: Check if the caller associated with the project
        try:
            role = self.database_services.projects.get_role(caller_id, project_id)
            if not role:
                raise PerformanceReviewError(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"User {caller_id} is not associated with project {project_id}.",
                )
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        # Step 2: Delegate to backend to list cycles
        return self.backend.list_cycles(project_id, caller_id)

    def create_cycle(
        self, project_id: int, caller_id: int, body: CreateCycleRequest
    ) -> ReviewCycleResponse:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.create_cycle(project_id, caller_id, body)

    def resolve_deadline(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: ResolveDeadlineRequest,
    ) -> ReviewCycleResponse:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.resolve_deadline(project_id, cycle_id, caller_id, body)

    def skip_pending(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: SkipPendingRequest,
    ) -> ReviewCycleResponse:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.skip_pending(project_id, cycle_id, caller_id, body)

    def get_tracking(
        self, project_id: int, cycle_id: str, caller_id: int
    ) -> CycleTrackingSnapshotResponse:
        role = self.database_services.projects.get_role(caller_id, project_id)
        if not role:
            raise PerformanceReviewError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {caller_id} is not associated with project {project_id}.",
            )

        snapshot = self.backend.get_tracking(project_id, cycle_id, caller_id)
        if role.lower() == "manager":
            return snapshot

        published_review = next(
            (
                reviewee
                for reviewee in snapshot.reviewees
                if reviewee.id == str(caller_id)
                and not reviewee.excluded
                and reviewee.isCalibrated
            ),
            None,
        )
        public_reviewees = []
        if published_review is not None:
            public_reviewees.append(
                published_review.model_copy(
                    update={
                        "selfReportMarkdown": "",
                        "peers": [],
                        "peersSubmittedCount": 0,
                        "peerReports": [],
                    }
                )
            )

        # The repository already scopes workspace assignments and their drafts to the caller.
        return snapshot.model_copy(
            update={"pendingReviewers": [], "reviewees": public_reviewees}
        )

    def send_reminders(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: SendCycleReminderRequest,
    ) -> SendReminderResponse:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.send_reminders(project_id, cycle_id, caller_id, body)

    def update_task_weight(
        self,
        project_id: int,
        cycle_id: str,
        user_id: str,
        caller_id: int,
        body: UpdateTaskWeightRequest,
    ) -> UpdateWeightResponse:
        # Step 1: Check if the caller is associated with the project
        try:
            role = self.database_services.projects.get_role(caller_id, project_id)
            if not role:
                raise PerformanceReviewError(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"User {caller_id} is not associated with project {project_id}.",
                )
            if role.lower() != "manager" and body.role == "manager":
                raise PerformanceReviewError(
                    403, "Only managers can update calibrated manager weights."
                )
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.update_task_weight(
            project_id, cycle_id, user_id, caller_id, body
        )

    def upsert_review(
        self,
        project_id: int,
        cycle_id: str,
        kind: str,
        caller_id: int,
        body: UpsertReviewReportRequest,
    ) -> UpsertReviewResponse:
        # Step 1: Check if the caller is associated with the project
        try:
            role = self.database_services.projects.get_role(caller_id, project_id)
            if not role:
                raise PerformanceReviewError(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"User {caller_id} is not associated with project {project_id}.",
                )
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        # Step 2: Delegate to backend to upsert review
        return self.backend.upsert_review(project_id, cycle_id, kind, caller_id, body)

    def publish_final_review(
        self,
        project_id: int,
        cycle_id: str,
        user_id: str,
        caller_id: int,
        body: PublishFinalReviewRequest,
    ) -> PublishReviewResponse:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        return self.backend.publish_final_review(
            project_id, cycle_id, user_id, caller_id, body
        )

    def generate_ai_report(
        self,
        project_id: int,
        cycle_id: str,
        caller_id: int,
        body: AiReportRequest,
    ) -> AiReportResponse:
        snapshot = self.backend.get_tracking(project_id, cycle_id, caller_id)
        reviewee = next(
            (r for r in snapshot.reviewees if r.id == body.targetUserId), None
        )
        if reviewee is None:
            raise PerformanceReviewError(404, "Target reviewee not found in cycle.")

        api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GEMINI_API_KEY_1")
        if self.ai_client is not None or api_key:
            try:
                client = self.ai_client
                if client is None:
                    from google import genai

                    client = genai.Client(api_key=api_key)
                evidence = (
                    "\n".join(
                        f"- {t.title} | {t.status} | weight={t.managerWeight} | note={t.managerReview}"
                        for t in reviewee.tasks
                    )
                    or "No tasks recorded."
                )
                if body.mode == "polish":
                    prompt = (
                        f"Polish and structure this {body.kind} performance review draft in concise Markdown. "
                        f"Preserve facts and return only Markdown.\n\nDraft:\n{body.draftText}"
                    )
                else:
                    prompt = (
                        f"Write a concise, objective {body.kind} performance review in Markdown for {reviewee.name} "
                        f"in cycle '{snapshot.cycle.name}'.\n"
                        f"Stats: completion={reviewee.stats.completion}, onTime={reviewee.stats.onTime}, "
                        f"points={reviewee.defaultPoints}.\nTasks:\n{evidence}\n"
                        "Return only Markdown."
                    )
                resp = client.models.generate_content(
                    model="gemini-3.5-flash-lite",
                    contents=prompt,
                )
                text = (getattr(resp, "text", None) or "").strip()
                if text:
                    return AiReportResponse(markdown=text)
            except Exception as exc:
                logger.warning("Gemini AI report fallback triggered: %s", exc)

        markdown = _fallback_ai_markdown(
            reviewee, snapshot.cycle.name, body.kind, body.mode, body.draftText
        )
        return AiReportResponse(markdown=markdown)

    def export_final_report(
        self,
        project_id: int,
        cycle_id: str,
        user_id: str,
        caller_id: int,
        fmt: str,
    ) -> tuple[bytes, str, str]:
        # Step 1: Check if the caller is a manager of the project
        try:
            self.require_manager(caller_id, project_id)
        except PerformanceReviewError as e:
            raise PerformanceReviewError(status_code=e.status_code, detail=e.detail)

        snapshot = self.backend.get_tracking(project_id, cycle_id, caller_id)
        reviewee = next((r for r in snapshot.reviewees if r.id == str(user_id)), None)
        if reviewee is None:
            raise PerformanceReviewError(404, "Reviewee not found in cycle.")

        rating_str = (
            f"{reviewee.finalRating}/5"
            if reviewee.finalRating
            else "Draft (Unpublished)"
        )
        lines = [
            f"# Performance Review Report — {reviewee.name}",
            f"Cycle: {snapshot.cycle.name} ({snapshot.cycle.timeSpan})",
            f"Rating: {rating_str}",
            f"Completion: {reviewee.stats.completion} | On-Time: {reviewee.stats.onTime} | Points: {reviewee.defaultPoints}",
            "",
            "## Task Evidence",
        ]
        for t in reviewee.tasks:
            lines.append(
                f"- {t.title} [{t.status}] (Manager weight: {t.managerWeight}, Self weight: {t.selfWeight})"
            )
            if t.managerReview:
                lines.append(f"  Note: {t.managerReview}")
        if not reviewee.tasks:
            lines.append("- No tasks recorded in this cycle.")

        lines.extend(
            [
                "",
                "## Manager Evaluation",
                reviewee.managerReportMarkdown or "_Not yet written._",
            ]
        )
        lines.extend(
            ["", "## Self Review", reviewee.selfReportMarkdown or "_Not submitted._"]
        )
        lines.extend(["", "## Peer Reviews"])
        for peer in reviewee.peerReports:
            lines.append(
                f"### {peer.reviewerName} ({'Submitted' if peer.submitted else 'Pending'})"
            )
            lines.append(peer.markdown or "_No content._")

        safe_name = f"performance-review-{cycle_id}-{user_id}"
        if fmt == "docx":
            return (
                _build_docx_bytes(f"Performance Review — {reviewee.name}", lines),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                f"{safe_name}.docx",
            )
        if fmt == "pdf":
            return (
                _build_pdf_bytes(lines),
                "application/pdf",
                f"{safe_name}.pdf",
            )
        md_bytes = "\n".join(lines).encode("utf-8")
        return md_bytes, "text/markdown; charset=utf-8", f"{safe_name}.md"
