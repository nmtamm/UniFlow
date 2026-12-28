"""Pydantic schemas for the Performance Review module (5-screen workflow)."""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal, Optional

from pydantic import AwareDatetime, BaseModel, BeforeValidator, Field, field_validator, model_validator


TaskWeight = Literal["light", "normal", "heavy"]
ReviewCycleStatus = Literal["peer_reviewing", "manager_reviewing", "completed"]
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

    @field_validator("name", mode="before")
    @classmethod
    def _trim_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _require_non_empty_cycle(self) -> "CreateCycleRequest":
        if not any(not item.excluded for item in self.assignments):
            raise ValueError("A cycle cannot be empty. Include at least one reviewee.")
        if not self.metrics:
            raise ValueError("Select at least one performance metric.")
        try:
            start_d = date.fromisoformat(self.startDate)
        except ValueError as exc:
            raise ValueError("startDate must be in YYYY-MM-DD format.") from exc
        try:
            end_d = date.fromisoformat(self.endDate)
        except ValueError as exc:
            raise ValueError("endDate must be in YYYY-MM-DD format.") from exc
        if start_d > end_d:
            raise ValueError("End date must be on or after start date.")
        min_after_end = datetime.combine(
            end_d + timedelta(days=1), time(0, 0), timezone(timedelta(hours=7))
        )
        if self.deadline < min_after_end:
            raise ValueError(
                f"Submission deadline must be at least {(end_d + timedelta(days=1)).isoformat()} 00:00 (after End Date)."
            )
        now_minute = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        if self.deadline <= now_minute:
            raise ValueError("Submission deadline must be later than the current time.")
        return self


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
    cycleId: Annotated[str, BeforeValidator(lambda v: str(v))]
    projectId: int
    scope: Literal["all_pending", "reviewee", "reviewer"]
    targets: list[ReminderTarget] = Field(default_factory=list)


class UpdateTaskWeightRequest(BaseModel):
    taskId: int = Field(gt=0)
    role: Literal["self", "manager"]
    weight: TaskWeight


MIN_REVIEW_NON_WHITESPACE_CHARS = 50


class UpsertReviewReportRequest(BaseModel):
    targetUserId: str
    kind: Literal["self", "peer"]
    markdown: str
    submit: bool = False

    @model_validator(mode="after")
    def validate_non_empty_submission(self):
        if self.submit:
            non_ws_len = len(re.sub(r"\s+", "", self.markdown))
            if non_ws_len == 0:
                raise ValueError("Review content cannot be empty when submitting.")
            if non_ws_len < MIN_REVIEW_NON_WHITESPACE_CHARS:
                raise ValueError(
                    f"Review must contain at least {MIN_REVIEW_NON_WHITESPACE_CHARS} non-whitespace characters."
                )
        return self


class PublishFinalReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    markdown: str

    @field_validator("markdown")
    @classmethod
    def validate_min_length(cls, value: str) -> str:
        non_ws_len = len(re.sub(r"\s+", "", value))
        if non_ws_len == 0:
            raise ValueError("Review content cannot be empty when finalizing.")
        if non_ws_len < MIN_REVIEW_NON_WHITESPACE_CHARS:
            raise ValueError(
                f"Review must contain at least {MIN_REVIEW_NON_WHITESPACE_CHARS} non-whitespace characters."
            )
        return value


class SaveManagerDraftRequest(BaseModel):
    markdown: str = ""
    rating: Optional[int] = Field(default=None, ge=1, le=5)


class AiReportRequest(BaseModel):
    targetUserId: str
    kind: Literal["self", "peer", "manager"]
    mode: Literal["generate", "polish"]
    draftText: str = Field(default="", max_length=5000)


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
    selfWeightReviewed: bool = False
    managerWeightReviewed: bool = False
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
    role: Optional[Literal["manager", "member"]] = None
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


class SaveManagerDraftResponse(BaseModel):
    saved: bool = True
    updatedAt: str


class DeleteCycleResponse(BaseModel):
    deleted: bool = True
    cycleId: str


class AiReportResponse(BaseModel):
    markdown: str
