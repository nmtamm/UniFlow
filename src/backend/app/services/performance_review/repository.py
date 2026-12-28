"""SQL Server repository for the Performance Review module."""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import date, datetime, time, timezone
from typing import Any, Optional

from ...schemas.performance_review import (
    CreateCycleRequest,
    CycleTrackingSnapshotResponse,
    DeleteCycleResponse,
    MemberAssignmentResponse,
    PeerEvaluationReportResponse,
    PendingReviewerItemResponse,
    PublishFinalReviewRequest,
    PublishReviewResponse,
    ResolveDeadlineRequest,
    ReviewCycleResponse,
    ReviewEvidenceTaskResponse,
    RevieweeProgressResponse,
    RevieweeStatsResponse,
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

WEIGHT_POINTS: dict[str, int] = {"light": 1, "normal": 2, "heavy": 3}


class PerformanceReviewError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


_REVIEWEE_COLUMNS = {
    "cycle_id": "[cycle_id]",
    "user_id": "[user_id]",
    "self_skipped": "[self_skipped]",
    "self_submitted": "[self_submitted]",
    "self_markdown": "[self_markdown]",
    "final_rating": "[final_rating]",
    "manager_markdown": "[manager_markdown]",
    "is_calibrated": "[is_calibrated]",
    "published_at": "[published_at]",
}
_PEER_ASSIGNMENT_COLUMNS = {
    "cycle_id": "[cycle_id]",
    "reviewee_id": "[reviewee_id]",
    "reviewer_id": "[reviewer_id]",
    "submitted": "[submitted]",
    "markdown": "[markdown]",
    "skipped": "[skipped]",
}
_CYCLE_COLUMNS = {
    "id": "[id]",
    "project_id": "[project_id]",
    "deadline": "[deadline]",
    "status": "[status]",
}
_TASK_WEIGHT_COLUMNS = {
    "id": "[id]",
    "self_weight": "[self_weight]",
    "manager_weight": "[manager_weight]",
}


class PerformanceReviewRepository:
    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ...database.database_connection import get_db_connection
            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise PerformanceReviewError(503, "Database is unavailable.")
        try:
            yield conn
        except Exception:
            if getattr(conn, "autocommit", True) is False:
                try:
                    conn.rollback()
                except Exception:
                    pass
            raise
        finally:
            conn.close()

    @staticmethod
    def _fmt_date(value: Any) -> str:
        if isinstance(value, datetime):
            return value.date().isoformat()
        if isinstance(value, date):
            return value.isoformat()
        return str(value)[:10]

    @staticmethod
    def _cycle_deadline_for_storage(value: datetime) -> datetime:
        return value.astimezone(timezone.utc).replace(tzinfo=None, second=0, microsecond=0)

    @staticmethod
    def _fmt_span(start_str: str, end_str: str) -> str:
        try:
            s = date.fromisoformat(start_str)
            e = date.fromisoformat(end_str)
            return f"{s.strftime('%d/%m/%Y')} – {e.strftime('%d/%m/%Y')}"
        except ValueError:
            return f"{start_str} – {end_str}"

    @staticmethod
    def _fmt_dt(value: Optional[datetime]) -> str:
        if value is None:
            return ""
        return value.strftime("%Y-%m-%d · %H:%M")

    @staticmethod
    def _fmt_delta(due: datetime, completed: datetime) -> str:
        diff_minutes = int((due - completed).total_seconds() // 60)
        if diff_minutes == 0:
            return "on time"
        abs_m = abs(diff_minutes)
        hours, mins = divmod(abs_m, 60)
        parts = []
        if hours:
            parts.append(f"{hours}h")
        if mins or not parts:
            parts.append(f"{mins}m")
        suffix = "early" if diff_minutes > 0 else "late"
        return f"{' '.join(parts)} {suffix}"

    @staticmethod
    def _parse_int_id(raw: str, label: str = "user_id") -> int:
        try:
            val = int(str(raw).strip())
            if val <= 0:
                raise ValueError
            return val
        except ValueError as exc:
            raise PerformanceReviewError(400, f"Invalid {label}: {raw}") from exc

    @staticmethod
    def _update_rows(
        cursor,
        table: str,
        allowed_columns: dict[str, str],
        updates: dict[str, Any],
        filters: dict[str, Any],
        coalesce_fields: set[str] | None = None,
    ) -> bool:
        unknown_updates = updates.keys() - allowed_columns.keys()
        unknown_filters = filters.keys() - allowed_columns.keys()
        if unknown_updates or unknown_filters:
            raise ValueError(
                "Unsupported performance review update fields: "
                f"{sorted(unknown_updates | unknown_filters)}"
            )
        if not updates or not filters:
            raise ValueError("Performance review updates require fields and selectors.")

        coalesce_fields = coalesce_fields or set()
        assignments = []
        params = []
        for field, value in updates.items():
            column = allowed_columns[field]
            if field in coalesce_fields:
                assignments.append(f"{column} = COALESCE({column}, ?)")
            else:
                assignments.append(f"{column} = ?")
            params.append(value)
        where_clause = " AND ".join(
            f"{allowed_columns[field]} = ?" for field in filters
        )
        params.extend(filters.values())
        cursor.execute(
            f"UPDATE {table} SET {', '.join(assignments)} WHERE {where_clause}",
            *params,
        )
        return cursor.rowcount != 0

    def update_performance_reviewee_record(
        self,
        cursor,
        updates: dict[str, Any],
        filters: dict[str, Any],
        coalesce_fields=None,
    ) -> bool:
        return self._update_rows(
            cursor,
            "[Performance_Reviewee]",
            _REVIEWEE_COLUMNS,
            updates,
            filters,
            coalesce_fields,
        )

    def update_performance_peer_assignment_record(
        self,
        cursor,
        updates: dict[str, Any],
        filters: dict[str, Any],
        coalesce_fields=None,
    ) -> bool:
        return self._update_rows(
            cursor,
            "[Performance_Peer_Assignment]",
            _PEER_ASSIGNMENT_COLUMNS,
            updates,
            filters,
            coalesce_fields,
        )

    def update_performance_cycle_record(
        self,
        cursor,
        updates: dict[str, Any],
        filters: dict[str, Any],
    ) -> bool:
        return self._update_rows(
            cursor, "[Performance_Cycle]", _CYCLE_COLUMNS, updates, filters
        )

    def update_performance_task_weight_record(
        self,
        cursor,
        updates: dict[str, Any],
        filters: dict[str, Any],
    ) -> bool:
        return self._update_rows(
            cursor, "[Performance_Task_Weight]", _TASK_WEIGHT_COLUMNS, updates, filters
        )

    def _load_cycle_row(self, cursor, project_id: int, cycle_id: int | str):
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        cursor.execute(
            """
            SELECT [id], [project_id], [name], [preset], [start_date], [end_date], [deadline], [status], [metrics_json]
            FROM [Performance_Cycle]
            WHERE [id] = ? AND [project_id] = ?
            """,
            cycle_uid,
            project_id,
        )
        row = cursor.fetchone()
        if row is None:
            raise PerformanceReviewError(
                404, f"Performance cycle '{cycle_uid}' not found."
            )
        return row

    @staticmethod
    def _advance_expired_cycles_cursor(
        cursor,
        project_id: Optional[int] = None,
        now_utc: Optional[datetime] = None,
    ) -> int:
        now_naive_utc = (
            (now_utc or datetime.now(timezone.utc))
            .astimezone(timezone.utc)
            .replace(tzinfo=None, second=0, microsecond=0)
        )
        if project_id is not None:
            cursor.execute(
                """
                UPDATE [Performance_Cycle]
                SET [status] = 'manager_reviewing'
                WHERE [project_id] = ?
                  AND [status] = 'peer_reviewing'
                  AND [deadline] <= ?
                """,
                project_id,
                now_naive_utc,
            )
        else:
            cursor.execute(
                """
                UPDATE [Performance_Cycle]
                SET [status] = 'manager_reviewing'
                WHERE [status] = 'peer_reviewing'
                  AND [deadline] <= ?
                """,
                now_naive_utc,
            )
        return int(getattr(cursor, "rowcount", 0) or 0)

    def advance_expired_cycles(
        self,
        project_id: Optional[int] = None,
        now_utc: Optional[datetime] = None,
    ) -> int:
        with self.connection() as conn:
            cursor = conn.cursor()
            updated = self._advance_expired_cycles_cursor(
                cursor, project_id=project_id, now_utc=now_utc
            )
            if updated > 0:
                conn.commit()
            return updated

    def _build_cycle_response_with_visibility(
        self, cursor, cycle_row, caller_id: int
    ) -> tuple[ReviewCycleResponse, bool]:
        cycle_uid = int(cycle_row[0])
        cycle_id = str(cycle_uid)
        project_id = int(cycle_row[1])
        name = str(cycle_row[2])
        start_str = self._fmt_date(cycle_row[4])
        end_str = self._fmt_date(cycle_row[5])
        deadline = cycle_row[6].replace(tzinfo=timezone.utc)
        status = str(cycle_row[7])

        cursor.execute(
            """
            SELECT pr.[user_id], pr.[excluded], pr.[self_submitted], pr.[self_skipped], r.[name]
            FROM [Performance_Reviewee] pr
            LEFT JOIN [Project_Member] pm
              ON pm.[project_id] = ? AND pm.[user_id] = pr.[user_id] AND pm.[pending_accept] = 0
            LEFT JOIN [Role] r ON r.[id] = pm.[role_id]
            WHERE pr.[cycle_id] = ?
            """,
            project_id,
            cycle_uid,
        )
        reviewee_rows = cursor.fetchall()
        active_reviewees = [r for r in reviewee_rows if not bool(r[1])]
        target_count = len(active_reviewees)

        cursor.execute(
            """
            SELECT [reviewee_id], [reviewer_id], [submitted], [skipped]
            FROM [Performance_Peer_Assignment]
            WHERE [cycle_id] = ?
            """,
            cycle_uid,
        )
        peer_rows = cursor.fetchall()

        has_pending = any(
            (not self._is_manager_role(r[4] if len(r) > 4 else None))
            and (not bool(r[2]) and not bool(r[3]))
            for r in active_reviewees
        ) or any((not bool(p[2]) and not bool(p[3])) for p in peer_rows)

        caller_reviewee = next(
            (r for r in active_reviewees if int(r[0]) == caller_id), None
        )
        caller_is_manager_reviewee = caller_reviewee is not None and self._is_manager_role(
            caller_reviewee[4] if len(caller_reviewee) > 4 else None
        )
        caller_peers = [p for p in peer_rows if int(p[1]) == caller_id]
        caller_has_assignment = (
            (caller_reviewee is not None and not caller_is_manager_reviewee)
            or bool(caller_peers)
        )
        if not caller_has_assignment:
            member_submitted = False
        else:
            self_done = (
                True
                if (caller_reviewee is None or caller_is_manager_reviewee)
                else bool(caller_reviewee[2])
            )
            peers_done = all(bool(p[2]) for p in caller_peers)
            member_submitted = self_done and peers_done

        return (
            ReviewCycleResponse(
                id=cycle_id,
                projectId=project_id,
                name=name,
                timeSpan=self._fmt_span(start_str, end_str),
                startDate=start_str,
                endDate=end_str,
                deadline=deadline,
                status=status,  # type: ignore[arg-type]
                targetCount=target_count,
                memberSubmitted=member_submitted,
                hasPending=has_pending,
            ),
            caller_has_assignment,
        )

    def _build_cycle_response(
        self, cursor, cycle_row, caller_id: int
    ) -> ReviewCycleResponse:
        response, _ = self._build_cycle_response_with_visibility(
            cursor, cycle_row, caller_id
        )
        return response

    def list_cycles(
        self, project_id: int, caller_id: int, is_manager: bool = True
    ) -> list[ReviewCycleResponse]:
        with self.connection() as conn:
            cursor = conn.cursor()
            if self._advance_expired_cycles_cursor(cursor, project_id=project_id) > 0:
                conn.commit()
            cursor.execute(
                """
                SELECT [id], [project_id], [name], [preset], [start_date], [end_date], [deadline], [status], [metrics_json]
                FROM [Performance_Cycle]
                WHERE [project_id] = ?
                ORDER BY [created_at] DESC
                """,
                project_id,
            )
            rows = cursor.fetchall()
            result: list[ReviewCycleResponse] = []
            for row in rows:
                cycle, caller_has_assignment = (
                    self._build_cycle_response_with_visibility(cursor, row, caller_id)
                )
                if is_manager or caller_has_assignment:
                    result.append(cycle)
            return result

    def delete_cycle(self, project_id: int, cycle_id: int | str) -> DeleteCycleResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            self._load_cycle_row(cursor, project_id, cycle_uid)
            cursor.execute(
                """
                DELETE FROM [Performance_Cycle]
                WHERE [id] = ? AND [project_id] = ?
                """,
                cycle_uid,
                project_id,
            )
            conn.commit()
            return DeleteCycleResponse(deleted=True, cycleId=str(cycle_uid))

    def create_cycle(
        self, project_id: int, caller_id: int, body: CreateCycleRequest
    ) -> ReviewCycleResponse:
        with self.connection() as conn:
            cursor = conn.cursor()

            metrics_json = json.dumps(body.metrics)
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO [Performance_Cycle]
                    ([project_id], [name], [preset], [start_date], [end_date], [deadline], [status], [metrics_json], [created_by])
                VALUES (?, ?, ?, ?, ?, ?, 'peer_reviewing', ?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                project_id,
                body.name.strip(),
                body.preset,
                body.startDate,
                body.endDate,
                self._cycle_deadline_for_storage(body.deadline),
                metrics_json,
                caller_id,
            )
            cycle_id = int(cursor.fetchone()[0])

            for assignment in body.assignments:
                rev_id = self._parse_int_id(assignment.revieweeId, "revieweeId")
                cursor.execute(
                    """
                    INSERT INTO [Performance_Reviewee] ([cycle_id], [user_id], [excluded])
                    VALUES (?, ?, ?)
                    """,
                    cycle_id,
                    rev_id,
                    1 if assignment.excluded else 0,
                )
                if not assignment.excluded:
                    seen_peers: set[int] = set()
                    for raw_peer_id in assignment.peerIds:
                        peer_id = self._parse_int_id(raw_peer_id, "peerId")
                        if peer_id == rev_id or peer_id in seen_peers:
                            continue
                        seen_peers.add(peer_id)
                        cursor.execute(
                            """
                            INSERT INTO [Performance_Peer_Assignment] ([cycle_id], [reviewee_id], [reviewer_id])
                            VALUES (?, ?, ?)
                            """,
                            cycle_id,
                            rev_id,
                            peer_id,
                        )

            conn.commit()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_id)
            return self._build_cycle_response(cursor, cycle_row, caller_id)

    def _apply_skips(self, cursor, cycle_id: str, reviewer_ids: list[str]) -> None:
        for item_id in reviewer_ids:
            if item_id.startswith("self-"):
                uid = self._parse_int_id(item_id[5:], "reviewerId")
                self.update_performance_reviewee_record(
                    cursor,
                    {"self_skipped": 1},
                    {"cycle_id": cycle_id, "user_id": uid, "self_submitted": 0},
                )
            elif item_id.startswith("peer-"):
                parts = item_id.split("-")
                if len(parts) == 3:
                    rev_id = self._parse_int_id(parts[1], "revieweeId")
                    peer_id = self._parse_int_id(parts[2], "reviewerId")
                    self.update_performance_peer_assignment_record(
                        cursor,
                        {"skipped": 1},
                        {
                            "cycle_id": cycle_id,
                            "reviewee_id": rev_id,
                            "reviewer_id": peer_id,
                            "submitted": 0,
                        },
                    )

    def resolve_deadline(
        self,
        project_id: int,
        cycle_id: int | str,
        caller_id: int,
        body: ResolveDeadlineRequest,
    ) -> ReviewCycleResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            self._load_cycle_row(cursor, project_id, cycle_uid)

            self.update_performance_cycle_record(
                cursor,
                {
                    "deadline": self._cycle_deadline_for_storage(body.extendedDeadline),
                    "status": "peer_reviewing",
                },
                {"id": cycle_uid, "project_id": project_id},
            )
            if body.skippedReviewerIds:
                self._apply_skips(cursor, cycle_uid, body.skippedReviewerIds)

            conn.commit()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            return self._build_cycle_response(cursor, cycle_row, caller_id)

    def skip_pending(
        self,
        project_id: int,
        cycle_id: int | str,
        caller_id: int,
        body: SkipPendingRequest,
    ) -> ReviewCycleResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            self._load_cycle_row(cursor, project_id, cycle_uid)

            if body.reviewerIds:
                self._apply_skips(cursor, cycle_uid, body.reviewerIds)
            else:
                self.update_performance_reviewee_record(
                    cursor,
                    {"self_skipped": 1},
                    {"cycle_id": cycle_uid, "self_submitted": 0},
                )
                self.update_performance_peer_assignment_record(
                    cursor,
                    {"skipped": 1},
                    {"cycle_id": cycle_uid, "submitted": 0},
                )

            self.update_performance_cycle_record(
                cursor,
                {"status": "manager_reviewing"},
                {"id": cycle_uid, "project_id": project_id},
            )
            conn.commit()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            return self._build_cycle_response(cursor, cycle_row, caller_id)

    def _fetch_reviewee_tasks(
        self,
        cursor,
        project_id: int,
        cycle_id: str,
        user_id: int,
        start_str: str,
        end_str: str,
    ) -> tuple[list[ReviewEvidenceTaskResponse], RevieweeStatsResponse]:
        cursor.execute(
            """
            SELECT [task_id], [self_weight], [manager_weight]
            FROM [Performance_Task_Weight]
            WHERE [cycle_id] = ? AND [reviewee_id] = ?
            """,
            cycle_id,
            user_id,
        )
        weight_map: dict[int, tuple[str, str]] = {
            int(r[0]): (r[1], r[2]) for r in cursor.fetchall()
        }

        end_dt = datetime.combine(date.fromisoformat(end_str), time(23, 59, 59))
        start_dt = datetime.combine(date.fromisoformat(start_str), time(0, 0, 0))

        cursor.execute(
            """
            SELECT [id], [title], [due_date], [complete_time], [status], [review]
            FROM [Task]
            WHERE [project_id] = ?
              AND [personal] = 0
              AND [user_id] = ?
              AND (
                  ([due_date] >= ? AND [due_date] <= ?)
                  OR ([assigned_time] >= ? AND [assigned_time] <= ?)
              )
            ORDER BY [due_date] ASC, [id] ASC
            """,
            project_id,
            user_id,
            start_dt,
            end_dt,
            start_dt,
            end_dt,
        )
        rows = cursor.fetchall()

        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        evidence_tasks: list[ReviewEvidenceTaskResponse] = []
        done_count = 0
        on_time_count = 0

        for r in rows:
            tid = int(r[0])
            title = str(r[1])
            due_dt: datetime = r[2]
            comp_dt: Optional[datetime] = r[3]
            status_raw = str(r[4])
            review_note = str(r[5]) if r[5] is not None else ""

            is_done = status_raw == "done"
            if is_done:
                done_count += 1

            if comp_dt is not None:
                on_time = comp_dt <= due_dt
                comp_str = (
                    f"{self._fmt_dt(comp_dt)} ({self._fmt_delta(due_dt, comp_dt)})"
                )
            else:
                on_time = True if is_done else (now_utc <= due_dt)
                comp_str = "On Going" if not is_done else self._fmt_dt(due_dt)

            if is_done and on_time:
                on_time_count += 1

            self_w, mgr_w = weight_map.get(tid, ("normal", "normal"))
            # Legacy rows default both roles to normal, even when only one chose a weight.
            # Preserve that value for historical totals. Explicit normal is stored separately.
            task_status = (
                "Pending" if not is_done else ("On-Time" if on_time else "Late")
            )
            evidence_tasks.append(
                ReviewEvidenceTaskResponse(
                    id=tid,
                    title=title,
                    status=task_status,  # type: ignore[arg-type]
                    selfWeight="normal" if self_w == "normal_checked" else self_w,
                    selfWeightReviewed=self_w != "normal",
                    managerWeight="normal" if mgr_w == "normal_checked" else mgr_w,
                    managerWeightReviewed=mgr_w != "normal",
                    deadline=self._fmt_dt(due_dt),
                    completionTime=comp_str,
                    managerReview=review_note,
                )
            )

        total = len(evidence_tasks)
        completion_pct = f"{round(done_count * 100 / total)}%" if total > 0 else "0%"
        on_time_pct = (
            f"{round(on_time_count * 100 / done_count)}%" if done_count > 0 else "N/A"
        )
        return evidence_tasks, RevieweeStatsResponse(
            completion=completion_pct, onTime=on_time_pct
        )

    def get_tracking(
        self, project_id: int, cycle_id: int | str, caller_id: int
    ) -> CycleTrackingSnapshotResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            cycle = self._build_cycle_response(cursor, cycle_row, caller_id)

            cursor.execute(
                """
                SELECT pr.[user_id], COALESCE(u.[fullname], u.[user_name] COLLATE DATABASE_DEFAULT),
                       pr.[excluded], pr.[self_submitted], pr.[self_markdown],
                       pr.[self_skipped], pr.[manager_markdown], pr.[final_rating],
                       pr.[is_calibrated], r.[name]
                FROM [Performance_Reviewee] pr
                JOIN [User] u ON u.[id] = pr.[user_id]
                LEFT JOIN [Project_Member] pm
                  ON pm.[project_id] = ? AND pm.[user_id] = pr.[user_id] AND pm.[pending_accept] = 0
                LEFT JOIN [Role] r ON r.[id] = pm.[role_id]
                WHERE pr.[cycle_id] = ?
                ORDER BY pr.[id] ASC
                """,
                project_id,
                cycle_uid,
            )
            reviewee_rows = cursor.fetchall()

            cursor.execute(
                """
                SELECT pa.[reviewee_id], pa.[reviewer_id],
                       COALESCE(u.[fullname], u.[user_name] COLLATE DATABASE_DEFAULT),
                       pa.[submitted], pa.[submitted_at], pa.[markdown], pa.[skipped]
                FROM [Performance_Peer_Assignment] pa
                JOIN [User] u ON u.[id] = pa.[reviewer_id]
                WHERE pa.[cycle_id] = ?
                ORDER BY pa.[id] ASC
                """,
                cycle_uid,
            )
            peer_rows = cursor.fetchall()

            peers_by_reviewee: dict[int, list[Any]] = {}
            for p in peer_rows:
                peers_by_reviewee.setdefault(int(p[0]), []).append(p)

            reviewees: list[RevieweeProgressResponse] = []
            pending_reviewers: list[PendingReviewerItemResponse] = []
            member_assignments: list[MemberAssignmentResponse] = []

            for r in reviewee_rows:
                uid = int(r[0])
                name = str(r[1])
                excluded = bool(r[2])
                self_submitted = bool(r[3])
                self_markdown = str(r[4] or "")
                self_skipped = bool(r[5])
                manager_markdown = str(r[6] or "")
                final_rating = int(r[7]) if r[7] is not None else None
                is_calibrated = bool(r[8])
                raw_role = r[9] if len(r) > 9 else None
                is_manager_reviewee = self._is_manager_role(raw_role)
                normalized_role = (
                    "manager" if is_manager_reviewee else ("member" if raw_role else None)
                )

                tasks, stats = self._fetch_reviewee_tasks(
                    cursor, project_id, cycle_uid, uid, cycle.startDate, cycle.endDate
                )
                tasks_count = len(tasks)
                workload_status = (
                    "no_tasks"
                    if tasks_count == 0
                    else ("low_tasks" if tasks_count <= 1 else "normal")
                )

                default_points = sum(
                    WEIGHT_POINTS[t.managerWeight]
                    for t in tasks
                    if t.status != "Pending"
                )
                self_points = sum(
                    WEIGHT_POINTS[t.selfWeight] for t in tasks if t.status != "Pending"
                )

                rev_peers = peers_by_reviewee.get(uid, [])
                peer_ids = [str(int(p[1])) for p in rev_peers]
                peers_submitted_count = sum(1 for p in rev_peers if bool(p[3]))
                peer_reports = [
                    PeerEvaluationReportResponse(
                        reviewerId=str(int(p[1])),
                        reviewerName=str(p[2]),
                        submitted=bool(p[3]),
                        submittedAt=self._fmt_date(p[4]) if p[4] is not None else None,
                        markdown=str(p[5] or ""),
                    )
                    for p in rev_peers
                ]

                reviewees.append(
                    RevieweeProgressResponse(
                        id=str(uid),
                        name=name,
                        role=normalized_role,
                        excluded=excluded,
                        status=workload_status,  # type: ignore[arg-type]
                        tasksCount=tasks_count,
                        hasSubmittedSelf=self_submitted,
                        peers=peer_ids,
                        peersSubmittedCount=peers_submitted_count,
                        defaultPoints=default_points,
                        selfCalibratedPoints=self_points if tasks_count > 0 else 0,
                        isCalibrated=is_calibrated,
                        stats=stats,
                        tasks=tasks,
                        selfReportMarkdown=self_markdown,
                        peerReports=peer_reports,
                        managerReportMarkdown=manager_markdown,
                        finalRating=final_rating,
                    )
                )

                if not excluded:
                    if not self_submitted and not is_manager_reviewee:
                        pending_reviewers.append(
                            PendingReviewerItemResponse(
                                id=f"self-{uid}",
                                revieweeId=str(uid),
                                revieweeName=name,
                                reviewerId=str(uid),
                                reviewerName=name,
                                type="Self-Review",
                                skipped=self_skipped,
                            )
                        )
                    for p in rev_peers:
                        if not bool(p[3]):
                            peer_uid = int(p[1])
                            pending_reviewers.append(
                                PendingReviewerItemResponse(
                                    id=f"peer-{uid}-{peer_uid}",
                                    revieweeId=str(uid),
                                    revieweeName=name,
                                    reviewerId=str(peer_uid),
                                    reviewerName=str(p[2]),
                                    type="Peer Review",
                                    skipped=bool(p[6]),
                                )
                            )

                    if uid == caller_id and not is_manager_reviewee:
                        member_assignments.append(
                            MemberAssignmentResponse(
                                id=str(uid),
                                name=name,
                                isSelf=True,
                                submitted=self_submitted,
                                skipped=self_skipped,
                                stats=stats,
                                tasks=tasks,
                                draftMarkdown=self_markdown,
                            )
                        )
                    for p in rev_peers:
                        if int(p[1]) == caller_id:
                            member_assignments.append(
                                MemberAssignmentResponse(
                                    id=str(uid),
                                    name=name,
                                    isSelf=False,
                                    submitted=bool(p[3]),
                                    skipped=bool(p[6]),
                                    stats=stats,
                                    tasks=tasks,
                                    draftMarkdown=str(p[5] or ""),
                                )
                            )

            return CycleTrackingSnapshotResponse(
                cycle=cycle,
                reviewees=reviewees,
                pendingReviewers=pending_reviewers,
                memberAssignments=member_assignments,
            )

    def send_reminders(
        self,
        project_id: int,
        cycle_id: int | str,
        caller_id: int,
        body: SendCycleReminderRequest,
    ) -> SendReminderResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            self._load_cycle_row(cursor, project_id, cycle_uid)

            targets = []
            for target in body.targets:
                reviewer_id = self._parse_int_id(target.reviewerId, "reviewerId")
                if reviewer_id == caller_id:
                    continue
                targets.append(
                    {
                        "reviewee_id": self._parse_int_id(target.revieweeId, "revieweeId"),
                        "reviewer_id": reviewer_id,
                        "review_type": target.reviewType,
                    }
                )

            if not targets:
                return SendReminderResponse(sentCount=0, cycleId=str(cycle_uid))

            cursor.execute(
                """
                SET NOCOUNT ON;
                DECLARE @cycle_id INT = ?, @project_id INT = ?;
                DECLARE @recorded TABLE ([reviewer_id] INT NOT NULL);

                INSERT INTO [Performance_Cycle_Reminder]
                    ([cycle_id], [project_id], [reviewee_id], [reviewer_id],
                     [review_type], [scope], [sent_by])
                OUTPUT inserted.[reviewer_id] INTO @recorded ([reviewer_id])
                SELECT DISTINCT c.[id], c.[project_id], target.[reviewee_id],
                       target.[reviewer_id], target.[review_type], ?, ?
                FROM OPENJSON(?) WITH (
                    [reviewee_id] INT,
                    [reviewer_id] INT,
                    [review_type] VARCHAR(16)
                ) AS target
                JOIN [Performance_Cycle] c
                  ON c.[id] = @cycle_id AND c.[project_id] = @project_id
                JOIN [Project_Member] pm
                  ON pm.[project_id] = c.[project_id]
                 AND pm.[user_id] = target.[reviewer_id] AND pm.[pending_accept] = 0
                LEFT JOIN [Role] reviewer_role
                  ON reviewer_role.[id] = pm.[role_id]
                JOIN [Performance_Reviewee] reviewee
                  ON reviewee.[cycle_id] = c.[id] AND reviewee.[user_id] = target.[reviewee_id]
                LEFT JOIN [Performance_Peer_Assignment] peer
                  ON peer.[cycle_id] = c.[id] AND peer.[reviewee_id] = target.[reviewee_id]
                 AND peer.[reviewer_id] = target.[reviewer_id]
                WHERE c.[status] <> 'completed' AND reviewee.[excluded] = 0
                  AND LOWER(ISNULL(reviewer_role.[name], '')) <> 'manager'
                  AND (
                    (target.[review_type] = 'self'
                     AND target.[reviewee_id] = target.[reviewer_id]
                     AND reviewee.[self_submitted] = 0 AND reviewee.[self_skipped] = 0)
                    OR
                    (target.[review_type] = 'peer' AND peer.[submitted] = 0 AND peer.[skipped] = 0)
                  );

                SELECT COUNT(DISTINCT [reviewer_id]) FROM @recorded;
                """,
                cycle_uid,
                project_id,
                body.scope,
                caller_id,
                json.dumps(targets),
            )
            recipient_count = int(cursor.fetchone()[0])
            conn.commit()
            return SendReminderResponse(sentCount=recipient_count, cycleId=str(cycle_uid))

    @staticmethod
    def _is_manager_role(role: Any) -> bool:
        return bool(role) and str(role).strip().lower() == "manager"

    @staticmethod
    def _cycle_status(cycle_row) -> str:
        if isinstance(cycle_row, dict):
            return str(cycle_row.get("status") or "").strip()
        return str(cycle_row[7] if len(cycle_row) > 7 else "").strip()

    @staticmethod
    def _require_cycle_open_for_member(cycle_row) -> None:
        if len(cycle_row) > 7 and cycle_row[7] in ("manager_reviewing", "completed"):
            raise PerformanceReviewError(
                409, "This cycle is now in Manager Reviewing and is read-only."
            )

    def _require_editable_assignment(
        self, cursor, cycle_id: str, kind: str, target_uid: int, caller_id: int
    ) -> None:
        # Hold the assignment lock until the write commits.
        if kind == "self":
            cursor.execute(
                """
                SELECT [self_skipped] FROM [Performance_Reviewee] WITH (UPDLOCK)
                WHERE [cycle_id] = ? AND [user_id] = ?
                """,
                cycle_id,
                target_uid,
            )
            missing_error = PerformanceReviewError(404, "Reviewee not found in cycle.")
        else:
            cursor.execute(
                """
                SELECT [skipped] FROM [Performance_Peer_Assignment] WITH (UPDLOCK)
                WHERE [cycle_id] = ? AND [reviewee_id] = ? AND [reviewer_id] = ?
                """,
                cycle_id,
                target_uid,
                caller_id,
            )
            missing_error = PerformanceReviewError(
                403, "You are not assigned as a peer reviewer for this member."
            )

        assignment = cursor.fetchone()
        if assignment is None:
            raise missing_error

    def update_task_weight(
        self,
        project_id: int,
        cycle_id: int | str,
        user_id: str,
        caller_id: int,
        body: UpdateTaskWeightRequest,
    ) -> UpdateWeightResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        target_uid = self._parse_int_id(user_id, "user_id")
        with self.connection() as conn:
            if body.role == "self":
                conn.autocommit = False
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)

            if body.role == "self" and caller_id != target_uid:
                raise PerformanceReviewError(
                    403, "Members can only update self weights for their own tasks."
                )

            start_dt = datetime.combine(date.fromisoformat(self._fmt_date(cycle_row[4])), time(0, 0, 0))
            end_dt = datetime.combine(date.fromisoformat(self._fmt_date(cycle_row[5])), time(23, 59, 59))
            cursor.execute(
                """SELECT 1 FROM [Task] t JOIN [Performance_Reviewee] r ON r.user_id = t.user_id
                   WHERE t.id = ? AND t.project_id = ? AND t.user_id = ? AND t.personal = 0
                     AND t.status = 'done' AND r.cycle_id = ? AND r.excluded = 0
                     AND ((t.due_date >= ? AND t.due_date <= ?) OR (t.assigned_time >= ? AND t.assigned_time <= ?))""",
                body.taskId,
                project_id,
                target_uid, cycle_uid, start_dt, end_dt, start_dt, end_dt,
            )
            if cursor.fetchone() is None:
                raise PerformanceReviewError(
                    404, f"Task {body.taskId} not found for reviewee."
                )

            if body.role == "self":
                self._require_cycle_open_for_member(cycle_row)
                self._require_editable_assignment(cursor, cycle_uid, "self", target_uid, caller_id)
            else:
                cycle_status = self._cycle_status(cycle_row)
                if cycle_status == "peer_reviewing":
                    raise PerformanceReviewError(
                        409,
                        "Manager weight calibration unlocks once the cycle enters Manager Reviewing.",
                    )
                if cycle_status == "completed":
                    raise PerformanceReviewError(
                        409,
                        "This cycle is already completed — task weights can no longer be edited.",
                    )

            cursor.execute(
                """
                SELECT [id] FROM [Performance_Task_Weight]
                WHERE [cycle_id] = ? AND [reviewee_id] = ? AND [task_id] = ?
                """,
                cycle_uid,
                target_uid,
                body.taskId,
            )
            existing = cursor.fetchone()
            col = "self_weight" if body.role == "self" else "manager_weight"
            stored = "normal_checked" if body.weight == "normal" else body.weight
            if existing is None:
                self_w = stored if body.role == "self" else "normal"
                mgr_w = stored if body.role == "manager" else "normal"
                cursor.execute(
                    """
                    INSERT INTO [Performance_Task_Weight]
                        ([cycle_id], [reviewee_id], [task_id], [self_weight], [manager_weight])
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    cycle_uid,
                    target_uid,
                    body.taskId,
                    self_w,
                    mgr_w,
                )
            else:
                self.update_performance_task_weight_record(
                    cursor,
                    {col: stored},
                    {"id": int(existing[0])},
                )

            conn.commit()
            tasks, _ = self._fetch_reviewee_tasks(
                cursor,
                project_id,
                cycle_uid,
                target_uid,
                self._fmt_date(cycle_row[4]),
                self._fmt_date(cycle_row[5]),
            )
            field_attr = "selfWeight" if body.role == "self" else "managerWeight"
            points = sum(
                WEIGHT_POINTS[getattr(t, field_attr)]
                for t in tasks
                if t.status != "Pending"
            )
            return UpdateWeightResponse(calibratedPoints=points)

    def _require_weights(self, cursor, project_id, cycle_uid, target_uid, cycle_row, role):
        tasks, _ = self._fetch_reviewee_tasks(
            cursor, project_id, cycle_uid, target_uid,
            self._fmt_date(cycle_row[4]), self._fmt_date(cycle_row[5]),
        )
        missing = sum(
            1 for task in tasks if task.status != "Pending"
            and not (task.selfWeightReviewed if role == "self" else task.managerWeightReviewed)
        )
        if missing:
            raise PerformanceReviewError(409, f"Review all task weights first ({missing} remaining).")

    def upsert_review(
        self,
        project_id: int,
        cycle_id: int | str,
        kind: str,
        caller_id: int,
        body: UpsertReviewReportRequest,
    ) -> UpsertReviewResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        target_uid = self._parse_int_id(body.targetUserId, "targetUserId")
        if kind == "self" and caller_id != target_uid:
            raise PerformanceReviewError(403, "You can only edit your own self-review.")

        with self.connection() as conn:
            conn.autocommit = False
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            self._require_cycle_open_for_member(cycle_row)
            self._require_editable_assignment(cursor, cycle_uid, kind, target_uid, caller_id)

            if kind == "self":
                updates = {"self_markdown": body.markdown}
                if body.submit:
                    self._require_weights(cursor, project_id, cycle_uid, target_uid, cycle_row, "self")
                    updates["self_submitted"] = 1
                updated = self.update_performance_reviewee_record(
                    cursor,
                    updates,
                    {"cycle_id": cycle_uid, "user_id": target_uid},
                )
                if not updated:
                    raise PerformanceReviewError(404, "Reviewee not found in cycle.")
            else:
                updates = {"markdown": body.markdown}
                if body.submit:
                    updates["submitted"] = 1
                updated = self.update_performance_peer_assignment_record(
                    cursor,
                    updates,
                    {
                        "cycle_id": cycle_uid,
                        "reviewee_id": target_uid,
                        "reviewer_id": caller_id,
                    },
                )
                if not updated:
                    raise PerformanceReviewError(
                        403, "You are not assigned as a peer reviewer for this member."
                    )

            conn.commit()
            return UpsertReviewResponse(
                submitted=body.submit,
                updatedAt=datetime.now(timezone.utc)
                .replace(microsecond=0)
                .isoformat()
                .replace("+00:00", "Z"),
            )

    def save_manager_draft(
        self,
        project_id: int,
        cycle_id: int | str,
        user_id: str,
        caller_id: int,
        body: SaveManagerDraftRequest,
    ) -> SaveManagerDraftResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        target_uid = self._parse_int_id(user_id, "user_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            if self._cycle_status(cycle_row) != "manager_reviewing":
                raise PerformanceReviewError(
                    409,
                    "Manager review drafts can only be saved during Manager Reviewing.",
                )

            fields: dict[str, Any] = {"manager_markdown": body.markdown}
            if body.rating is not None:
                fields["final_rating"] = body.rating

            updated = self.update_performance_reviewee_record(
                cursor,
                fields,
                {"cycle_id": cycle_uid, "user_id": target_uid},
            )
            if not updated:
                raise PerformanceReviewError(404, "Reviewee not found in cycle.")

            conn.commit()
            return SaveManagerDraftResponse(
                saved=True,
                updatedAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            )

    def publish_final_review(
        self,
        project_id: int,
        cycle_id: int | str,
        user_id: str,
        caller_id: int,
        body: PublishFinalReviewRequest,
    ) -> PublishReviewResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        target_uid = self._parse_int_id(user_id, "user_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            cycle_status = self._cycle_status(cycle_row)
            if cycle_status == "peer_reviewing":
                raise PerformanceReviewError(
                    409,
                    "Final reviews can only be published during Manager Reviewing.",
                )
            if cycle_status == "completed":
                raise PerformanceReviewError(409, "Completed cycles cannot be edited.")

            self._require_weights(cursor, project_id, cycle_uid, target_uid, cycle_row, "manager")
            now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
            updated = self.update_performance_reviewee_record(
                cursor,
                {
                    "final_rating": body.rating,
                    "manager_markdown": body.markdown,
                    "is_calibrated": 1,
                    "published_at": now_utc,
                },
                {"cycle_id": cycle_uid, "user_id": target_uid},
            )
            if not updated:
                raise PerformanceReviewError(404, "Reviewee not found in cycle.")

            conn.commit()
            return PublishReviewResponse(published=True, rating=body.rating)

    def complete_cycle(
        self,
        project_id: int,
        cycle_id: int | str,
        caller_id: int,
    ) -> ReviewCycleResponse:
        cycle_uid = self._parse_int_id(cycle_id, "cycle_id")
        with self.connection() as conn:
            cursor = conn.cursor()
            cycle_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            if self._cycle_status(cycle_row) != "manager_reviewing":
                raise PerformanceReviewError(
                    409,
                    "Cycle must be in Manager Reviewing before it can be finalized.",
                )

            cursor.execute(
                """
                SELECT COUNT(*)
                FROM [Performance_Reviewee]
                WHERE [cycle_id] = ? AND [excluded] = 0 AND [is_calibrated] = 0
                """,
                cycle_uid,
            )
            remaining = int(cursor.fetchone()[0])
            if remaining > 0:
                raise PerformanceReviewError(
                    400,
                    f"Cannot finalize cycle: {remaining} reviewee(s) still need task weights or a final review.",
                )

            self.update_performance_cycle_record(
                cursor,
                {"status": "completed"},
                {"id": cycle_uid, "project_id": project_id},
            )
            conn.commit()
            updated_row = self._load_cycle_row(cursor, project_id, cycle_uid)
            return self._build_cycle_response(cursor, updated_row, caller_id)
