# ==============================================================================
# BACKEND PLACEHOLDER — PERFORMANCE REVIEW MODULE (COMMENTED OUT)
# Waiting for database schema & backend service implementation.
# Do NOT mount in app/main.py until endpoints and DB tables are ready.
# ==============================================================================

# from typing import Literal
# from fastapi import APIRouter, Depends, HTTPException, Query
# from pydantic import BaseModel, Field
#
# router = APIRouter(
#     prefix="/api/projects/{project_id}/performance-cycles",
#     tags=["performance-review"],
# )
#
#
# class CycleAssignmentInput(BaseModel):
#     revieweeId: str
#     peerIds: list[str]
#     excluded: bool = False
#
#
# class CreateCycleRequest(BaseModel):
#     name: str
#     preset: Literal["custom", "q1", "q2", "q3", "q4", "h1", "h2", "year"]
#     startDate: str
#     endDate: str
#     deadline: str
#     metrics: list[Literal["completion_rate", "on_time_rate", "calibrated_points"]]
#     assignments: list[CycleAssignmentInput]
#
#
# class ResolveDeadlineRequest(BaseModel):
#     extendedDeadline: str
#     skippedReviewerIds: list[str] = Field(default_factory=list)
#
#
# class SkipPendingRequest(BaseModel):
#     reviewerIds: list[str] = Field(default_factory=list)
#
#
# class ReminderTarget(BaseModel):
#     revieweeId: str
#     reviewerId: str
#     reviewType: Literal["self", "peer"]
#
#
# class SendCycleReminderRequest(BaseModel):
#     cycleId: str
#     projectId: int
#     scope: Literal["all_pending", "reviewee", "reviewer"]
#     targets: list[ReminderTarget]
#
#
# class UpdateTaskWeightRequest(BaseModel):
#     taskId: int
#     role: Literal["self", "manager"]
#     weight: Literal["light", "normal", "heavy"]  # 1 pt / 2 pts / 3 pts
#
#
# class UpsertReviewReportRequest(BaseModel):
#     targetUserId: str
#     kind: Literal["self", "peer"]
#     markdown: str
#     submit: bool = False
#
#
# class PublishFinalReviewRequest(BaseModel):
#     rating: int = Field(ge=1, le=5)
#     markdown: str
#
#
# class AiReportRequest(BaseModel):
#     targetUserId: str
#     kind: Literal["self", "peer", "manager"]
#     mode: Literal["generate", "polish"]
#     draftText: str = ""
#
#
# @router.get("")
# async def list_performance_cycles(project_id: int):
#     """GET /api/projects/{project_id}/performance-cycles"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.post("")
# async def create_performance_cycle(project_id: int, body: CreateCycleRequest):
#     """POST /api/projects/{project_id}/performance-cycles"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.patch("/{cycle_id}/deadline")
# async def resolve_cycle_deadline(project_id: int, cycle_id: str, body: ResolveDeadlineRequest):
#     """PATCH /api/projects/{project_id}/performance-cycles/{cycle_id}/deadline"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.post("/{cycle_id}/skip-pending")
# async def skip_pending_reviewers(project_id: int, cycle_id: str, body: SkipPendingRequest):
#     """POST /api/projects/{project_id}/performance-cycles/{cycle_id}/skip-pending"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.get("/{cycle_id}/tracking")
# async def get_cycle_tracking(project_id: int, cycle_id: str):
#     """GET /api/projects/{project_id}/performance-cycles/{cycle_id}/tracking"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.post("/{cycle_id}/reminders")
# async def send_cycle_reminders(project_id: int, cycle_id: str, body: SendCycleReminderRequest):
#     """POST /api/projects/{project_id}/performance-cycles/{cycle_id}/reminders"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.patch("/{cycle_id}/reviewees/{user_id}/weights")
# async def update_review_task_weight(
#     project_id: int, cycle_id: str, user_id: str, body: UpdateTaskWeightRequest
# ):
#     """PATCH /api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/weights"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.put("/{cycle_id}/reviews/{kind}")
# async def upsert_review_report(
#     project_id: int, cycle_id: str, kind: Literal["self", "peer"], body: UpsertReviewReportRequest
# ):
#     """PUT /api/projects/{project_id}/performance-cycles/{cycle_id}/reviews/{kind}"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.post("/{cycle_id}/reviewees/{user_id}/publish")
# async def publish_final_review(
#     project_id: int, cycle_id: str, user_id: str, body: PublishFinalReviewRequest
# ):
#     """POST /api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/publish"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.post("/{cycle_id}/ai/report")
# async def generate_ai_report(project_id: int, cycle_id: str, body: AiReportRequest):
#     """POST /api/projects/{project_id}/performance-cycles/{cycle_id}/ai/report"""
#     raise HTTPException(status_code=501, detail="Not implemented")
#
#
# @router.get("/{cycle_id}/reviewees/{user_id}/export")
# async def export_final_report(
#     project_id: number,
#     cycle_id: str,
#     user_id: str,
#     format: Literal["pdf", "docx", "markdown"] = Query("markdown"),
# ):
#     """GET /api/projects/{project_id}/performance-cycles/{cycle_id}/reviewees/{user_id}/export"""
#     raise HTTPException(status_code=501, detail="Not implemented")
