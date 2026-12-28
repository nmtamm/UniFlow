"""REST router for the Performance Review module."""

from __future__ import annotations

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response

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
from ..services.performance_review.service import PerformanceReviewService, ReviewAIError
from ..services.ai.feature import project_byo_enabled
from ..utils.auth_token import get_current_user_id
from .project_ai_run_routes import get_project_ai_caller, manual_ai_request

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/{user_id}/projects/{project_id}/performance-cycles",
    tags=["Performance Review"],
)


def get_performance_review_service() -> PerformanceReviewService:
    return PerformanceReviewService()


Service = Annotated[PerformanceReviewService, Depends(get_performance_review_service)]
CurrentUserId = Annotated[int, Depends(get_current_user_id)]


def get_review_ai_user(authorization: str | None = Header(default=None)) -> int:
    caller = get_project_ai_caller(authorization)
    return caller if caller is not None else get_current_user_id(authorization)


def execute(operation):
    try:
        return operation()
    except ReviewAIError as exc:
        raise HTTPException(
            status_code=exc.status_code, detail=exc.detail,
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except PerformanceReviewError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Performance review operation failed")
        raise HTTPException(
            status_code=500, detail="Performance review operation failed."
        ) from exc


@router.get(
    "",
    response_model=list[ReviewCycleResponse],
    summary="List performance review cycles for a project",
)
def list_performance_cycles(
    project_id: int, caller_id: CurrentUserId, service: Service
):
    return execute(lambda: service.list_cycles(project_id, caller_id))


@router.post(
    "",
    response_model=ReviewCycleResponse,
    status_code=201,
    summary="Create a new performance review cycle for a project",
)
def create_performance_cycle(
    project_id: int,
    body: CreateCycleRequest,
    caller_id: CurrentUserId,
    service: Service,
):
    return execute(lambda: service.create_cycle(project_id, caller_id, body))


@router.delete(
    "/{cycle_id}",
    response_model=DeleteCycleResponse,
    summary="Delete a performance review cycle for a project",
)
def delete_performance_cycle(
    project_id: int,
    cycle_id: int,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(lambda: service.delete_cycle(project_id, cycle_id, caller_id))


@router.patch(
    "/{cycle_id}/deadline",
    response_model=ReviewCycleResponse,
    summary="Resolve the deadline for a performance review cycle",
)
def resolve_cycle_deadline(
    project_id: int,
    cycle_id: int,
    body: ResolveDeadlineRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.resolve_deadline(project_id, cycle_id, caller_id, body)
    )


@router.post(
    "/{cycle_id}/skip-pending",
    response_model=ReviewCycleResponse,
    summary="Skip pending reviewers for a performance review cycle",
)
def skip_pending_reviewers(
    project_id: int,
    cycle_id: int,
    body: SkipPendingRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(lambda: service.skip_pending(project_id, cycle_id, caller_id, body))


@router.get(
    "/{cycle_id}/tracking",
    response_model=CycleTrackingSnapshotResponse,
    summary="Get tracking snapshot for a performance review cycle",
)
def get_cycle_tracking(
    project_id: int,
    cycle_id: int,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(lambda: service.get_tracking(project_id, cycle_id, caller_id))


@router.post(
    "/{cycle_id}/reminders",
    response_model=SendReminderResponse,
    summary="Send reminders for a performance review cycle",
)
def send_cycle_reminders(
    project_id: int,
    cycle_id: int,
    body: SendCycleReminderRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.send_reminders(project_id, cycle_id, caller_id, body)
    )


@router.patch(
    "/{cycle_id}/reviewees/{reviewee_id}/weights",
    response_model=UpdateWeightResponse,
    summary="Update review task weights for a reviewee in a cycle",
)
def update_review_task_weight(
    project_id: int,
    cycle_id: int,
    reviewee_id: str,
    body: UpdateTaskWeightRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.update_task_weight(
            project_id, cycle_id, reviewee_id, caller_id, body
        )
    )


@router.put(
    "/{cycle_id}/reviews/{kind}",
    response_model=UpsertReviewResponse,
    summary="Upsert a review report for a cycle",
)
def upsert_review_report(
    project_id: int,
    cycle_id: int,
    kind: Literal["self", "peer"],
    body: UpsertReviewReportRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.upsert_review(project_id, cycle_id, kind, caller_id, body)
    )


@router.put(
    "/{cycle_id}/reviewees/{reviewee_id}/draft",
    response_model=SaveManagerDraftResponse,
    summary="Save a manager's draft review for a reviewee in a cycle",
)
def save_manager_draft(
    project_id: int,
    cycle_id: int,
    reviewee_id: str,
    body: SaveManagerDraftRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.save_manager_draft(
            project_id, cycle_id, reviewee_id, caller_id, body
        )
    )


@router.post(
    "/{cycle_id}/reviewees/{reviewee_id}/publish",
    response_model=PublishReviewResponse,
    summary="Publish the final review for a reviewee in a cycle",
)
def publish_final_review(
    project_id: int,
    cycle_id: int,
    reviewee_id: str,
    body: PublishFinalReviewRequest,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(
        lambda: service.publish_final_review(
            project_id, cycle_id, reviewee_id, caller_id, body
        )
    )


@router.post(
    "/{cycle_id}/complete",
    response_model=ReviewCycleResponse,
    summary="Complete a performance review cycle for a project",
)
def complete_performance_cycle(
    project_id: int,
    cycle_id: int,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
):
    return execute(lambda: service.complete_cycle(project_id, cycle_id, caller_id))


@router.post(
    "/{cycle_id}/ai/report",
    response_model=AiReportResponse,
    summary="Generate an AI report for a performance review cycle",
)
def generate_ai_report(
    project_id: int,
    cycle_id: int,
    body: AiReportRequest,
    caller_id: Annotated[int, Depends(get_review_ai_user)],
    service: Service,
    user_id: int,
):
    if project_byo_enabled() and caller_id != user_id:
        raise HTTPException(403, "You cannot start an AI request as another user.")
    with manual_ai_request(
        caller_id, project_id, "review", cycle_id=str(cycle_id),
        target_id=body.targetUserId, mode=body.mode,
    ):
        return execute(
            lambda: service.generate_ai_report(project_id, cycle_id, caller_id, body)
        )


@router.get(
    "/{cycle_id}/reviewees/{reviewee_id}/export",
    summary="Export the final review report for a reviewee in a cycle",
)
def export_final_report(
    project_id: int,
    cycle_id: int,
    reviewee_id: str,
    caller_id: CurrentUserId,
    service: Service,
    user_id: int,
    format: Literal["pdf", "docx", "markdown"] = Query("markdown"),
):
    content, media_type, filename = execute(
        lambda: service.export_final_report(
            project_id, cycle_id, reviewee_id, caller_id, format
        )
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
