"""REST router for the Performance Review module."""

from __future__ import annotations

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from ..schemas.performance_review import (
    AiReportRequest,
    AiReportResponse,
    CreateCycleRequest,
    CycleTrackingSnapshotResponse,
    DeleteCycleResponse,
    PublishFinalReviewRequest,
    PublishReviewResponse,
    ResolveDeadlineRequest,
    ReviewCycleResponse,
    SaveManagerDraftRequest,
    SaveManagerDraftResponse,
    SendCycleReminderRequest,
    SendReminderResponse,
    SkipPendingRequest,
    UpdateTaskWeightRequest,
    UpdateWeightResponse,
    UpsertReviewReportRequest,
    UpsertReviewResponse,
)
from ..services.performance_review.repository import PerformanceReviewError
from ..services.performance_review.service import PerformanceReviewService
from ..utils.auth_token import get_current_user_id

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/projects/{project_id}/performance-cycles",
    tags=["Performance Review"],
)


def get_performance_review_service() -> PerformanceReviewService:
    return PerformanceReviewService()


Service = Annotated[PerformanceReviewService, Depends(get_performance_review_service)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]


def execute(operation):
    try:
        return operation()
    except PerformanceReviewError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Performance review operation failed")
        raise HTTPException(
            status_code=500, detail="Performance review operation failed."
        ) from exc


@router.get("", response_model=list[ReviewCycleResponse])
def list_performance_cycles(
    project_id: int, caller_id: CurrentUserId, service: Service
):
    return execute(lambda: service.list_cycles(project_id, caller_id))


@router.post("", response_model=ReviewCycleResponse, status_code=201)
def create_performance_cycle(
    project_id: int,
    body: CreateCycleRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(lambda: service.create_cycle(project_id, caller_id, body))


@router.delete("/{cycle_id}", response_model=DeleteCycleResponse)
def delete_performance_cycle(
    project_id: int,
    cycle_id: str,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(lambda: service.delete_cycle(project_id, cycle_id, caller_id))


@router.patch("/{cycle_id}/deadline", response_model=ReviewCycleResponse)
def resolve_cycle_deadline(
    project_id: int,
    cycle_id: str,
    body: ResolveDeadlineRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.resolve_deadline(project_id, cycle_id, caller_id, body)
    )


@router.post("/{cycle_id}/skip-pending", response_model=ReviewCycleResponse)
def skip_pending_reviewers(
    project_id: int,
    cycle_id: str,
    body: SkipPendingRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(lambda: service.skip_pending(project_id, cycle_id, caller_id, body))


@router.get("/{cycle_id}/tracking", response_model=CycleTrackingSnapshotResponse)
def get_cycle_tracking(
    project_id: int, cycle_id: str, caller_id: CurrentUserId, service: Service
):
    return execute(lambda: service.get_tracking(project_id, cycle_id, caller_id))


@router.post("/{cycle_id}/reminders", response_model=SendReminderResponse)
def send_cycle_reminders(
    project_id: int,
    cycle_id: str,
    body: SendCycleReminderRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.send_reminders(project_id, cycle_id, caller_id, body)
    )


@router.patch("/{cycle_id}/reviewees/{user_id}/weights", response_model=UpdateWeightResponse)
def update_review_task_weight(
    project_id: int,
    cycle_id: str,
    user_id: str,
    body: UpdateTaskWeightRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.update_task_weight(
            project_id, cycle_id, user_id, caller_id, body
        )
    )


@router.put("/{cycle_id}/reviews/{kind}", response_model=UpsertReviewResponse)
def upsert_review_report(
    project_id: int,
    cycle_id: str,
    kind: Literal["self", "peer"],
    body: UpsertReviewReportRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.upsert_review(project_id, cycle_id, kind, caller_id, body)
    )


@router.put("/{cycle_id}/reviewees/{user_id}/draft", response_model=SaveManagerDraftResponse)
def save_manager_draft(
    project_id: int,
    cycle_id: str,
    user_id: str,
    body: SaveManagerDraftRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.save_manager_draft(
            project_id, cycle_id, user_id, caller_id, body
        )
    )


@router.post("/{cycle_id}/reviewees/{user_id}/publish", response_model=PublishReviewResponse)
def publish_final_review(
    project_id: int,
    cycle_id: str,
    user_id: str,
    body: PublishFinalReviewRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.publish_final_review(
            project_id, cycle_id, user_id, caller_id, body
        )
    )


@router.post("/{cycle_id}/complete", response_model=ReviewCycleResponse)
def complete_performance_cycle(
    project_id: int,
    cycle_id: str,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(lambda: service.complete_cycle(project_id, cycle_id, caller_id))


@router.post("/{cycle_id}/ai/report", response_model=AiReportResponse)
def generate_ai_report(
    project_id: int,
    cycle_id: str,
    body: AiReportRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(
        lambda: service.generate_ai_report(project_id, cycle_id, caller_id, body)
    )


@router.get("/{cycle_id}/reviewees/{user_id}/export")
def export_final_report(
    project_id: int,
    cycle_id: str,
    user_id: str,
    caller_id: CurrentUserId,
    service: Service,
    format: Literal["pdf", "docx", "markdown"] = Query("markdown"),
):
    content, media_type, filename = execute(
        lambda: service.export_final_report(
            project_id, cycle_id, user_id, caller_id, format
        )
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
