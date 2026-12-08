"""Pydantic schemas for the Performance Review module (5-screen workflow)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal, Optional

from pydantic import AwareDatetime, BaseModel, BeforeValidator, Field


TaskWeight = Literal["light", "normal", "heavy"]
ReviewCycleStatus = Literal[
    "peer_reviewing", "manager_reviewing", "deadline_extended", "completed"
]
ReviewCyclePreset = Literal["custom", "q1", "q2", "q3", "q4", "h1", "h2", "year"]
CycleMetricKey = Literal["completion_rate", "on_time_rate", "calibrated_points"]
MemberWorkloadStatus = Literal["normal", "low_tasks", "no_tasks"]


def _parse_cycle_deadline(value: object) -> datetime:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        if len(value) == 10 and value[4] == "-" and value[7] == "-":
            return datetime.combine(
                date.fromisoformat(value), time(23, 59), timezone(timedelta(hours=7))
            )
        return datetime.fromisoformat(value)
    raise ValueError("Enter an ISO 8601 deadline or a date in YYYY-MM-DD format.")


CycleDeadlineInput = Annotated[AwareDatetime, BeforeValidator(_parse_cycle_deadline)]


class CycleAssignmentInput(BaseModel):
    revieweeId: str
    peerIds: list[str] = Field(default_factory=list)
    excluded: bool = False


class CreateCycleRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    preset: ReviewCyclePreset = "custom"
    startDate: str
    endDate: str
    deadline: CycleDeadlineInput
    metrics: list[CycleMetricKey] = Field(
        default_factory=lambda: ["completion_rate", "on_time_rate", "calibrated_points"]
    )
    assignments: list[CycleAssignmentInput] = Field(default_factory=list)


class ResolveDeadlineRequest(BaseModel):
    extendedDeadline: CycleDeadlineInput
    skippedReviewerIds: list[str] = Field(default_factory=list)


class SkipPendingRequest(BaseModel):
    reviewerIds: list[str] = Field(default_factory=list)


class ReminderTarget(BaseModel):
    revieweeId: str
    reviewerId: str
    reviewType: Literal["self", "peer"]


class SendCycleReminderRequest(BaseModel):
    cycleId: str
    projectId: int
    scope: Literal["all_pending", "reviewee", "reviewer"]
    targets: list[ReminderTarget] = Field(default_factory=list)


class UpdateTaskWeightRequest(BaseModel):
    taskId: int = Field(gt=0)
    role: Literal["self", "manager"]
    weight: TaskWeight


class UpsertReviewReportRequest(BaseModel):
    targetUserId: str
    kind: Literal["self", "peer"]
    markdown: str
    submit: bool = False


class PublishFinalReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    markdown: str


class AiReportRequest(BaseModel):
    targetUserId: str
    kind: Literal["self", "peer", "manager"]
    mode: Literal["generate", "polish"]
    draftText: str = ""


class ReviewCycleResponse(BaseModel):
    id: str
    projectId: int
    name: str
    timeSpan: str
    startDate: str
    endDate: str
    deadline: AwareDatetime
    status: ReviewCycleStatus
    targetCount: int
    memberSubmitted: bool
    hasPending: bool


class ReviewEvidenceTaskResponse(BaseModel):
    id: int
    title: str
    status: Literal["On-Time", "Late", "Pending"]
    selfWeight: TaskWeight
    managerWeight: TaskWeight
    deadline: str
    completionTime: str
    managerReview: str


class RevieweeStatsResponse(BaseModel):
    completion: str
    onTime: str


class PeerEvaluationReportResponse(BaseModel):
    reviewerId: str
    reviewerName: str
    submitted: bool
    submittedAt: Optional[str] = None
    markdown: str


class RevieweeProgressResponse(BaseModel):
    id: str
    name: str
    excluded: bool
    status: MemberWorkloadStatus
    tasksCount: int
    hasSubmittedSelf: bool
    peers: list[str]
    peersSubmittedCount: int
    defaultPoints: int
    selfCalibratedPoints: Optional[int] = None
    isCalibrated: bool
    stats: RevieweeStatsResponse
    tasks: list[ReviewEvidenceTaskResponse]
    selfReportMarkdown: str
    peerReports: list[PeerEvaluationReportResponse]
    managerReportMarkdown: str
    finalRating: Optional[int] = None


class PendingReviewerItemResponse(BaseModel):
    id: str
    revieweeId: str
    revieweeName: str
    reviewerId: str
    reviewerName: str
    type: Literal["Self-Review", "Peer Review"]
    skipped: bool


class MemberAssignmentResponse(BaseModel):
    id: str
    name: str
    isSelf: bool
    submitted: bool
    skipped: bool = False
    stats: RevieweeStatsResponse
    tasks: list[ReviewEvidenceTaskResponse]
    draftMarkdown: str


class CycleTrackingSnapshotResponse(BaseModel):
    cycle: ReviewCycleResponse
    reviewees: list[RevieweeProgressResponse]
    pendingReviewers: list[PendingReviewerItemResponse]
    memberAssignments: list[MemberAssignmentResponse]


class SendReminderResponse(BaseModel):
    sentCount: int
    cycleId: str


class UpdateWeightResponse(BaseModel):
    calibratedPoints: int


class UpsertReviewResponse(BaseModel):
    submitted: bool
    updatedAt: str


class PublishReviewResponse(BaseModel):
    published: bool
    rating: int


class AiReportResponse(BaseModel):
    markdown: str
