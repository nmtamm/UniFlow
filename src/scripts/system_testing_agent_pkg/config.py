"""Repository paths and component coverage scopes for system test execution."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent.parent
E2E_DIR = ROOT / "src" / "e2e"
TESTS_DIR = E2E_DIR / "tests"
DEFAULT_REPORT_DIR = ROOT / "reports" / "system-tests"

SYSTEM_COMPONENT_SCOPES: dict[str, dict[str, list[str]]] = {
    "register": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/auth/RegisterForm.tsx",
            "src/pages/Auth/*",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "login": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/auth/LoginForm.tsx",
            "src/pages/Auth/*",
            "src/services/api/auth.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "forget-password": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/auth/ForgotPasswordModal.tsx",
            "src/pages/Auth/*",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "update-full-name": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/account/ProfileCard.tsx",
            "src/features/account/useAccount.ts",
            "src/pages/Account/*",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "update-password": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/account/ChangePasswordForm.tsx",
            "src/features/account/useAccount.ts",
            "src/pages/Account/*",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "delete-account": {
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_cov_include": [
            "src/features/account/*",
            "src/features/auth/*",
            "src/pages/Account/*",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "add-api-key": {
        "be_cov_include": [
            "app/routers/project_ai_key_router.py",
            "app/services/ai/key_*",
            "app/services/projects/repository.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/ApiKeySection.tsx",
            "src/features/project-settings/SettingCard.tsx",
            "src/features/project-settings/logic.ts",
            "src/features/project-settings/useProjectSettings.ts",
            "src/services/api/projectApiKey.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "project-settings": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/*",
            "app/schemas/project.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/ProjectSettingsScreen.tsx",
            "src/features/project-settings/DurationField.tsx",
            "src/features/project-settings/RuleCard.tsx",
            "src/features/project-settings/SettingCard.tsx",
            "src/features/project-settings/SettingsHelp.tsx",
            "src/features/project-settings/logic.ts",
            "src/features/project-settings/useProjectSettings.ts",
            "src/pages/ProjectSettings/*",
            "src/services/api/projectSettings.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "add-project-members": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/repository.py",
            "app/services/projects/service.py",
            "app/schemas/project.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/TeamSection.tsx",
            "src/features/projects/DiscordRoleModal.tsx",
            "src/features/projects/RoleReviewModal.tsx",
            "src/features/projects/UsernameSearch.tsx",
            "src/features/project-settings/useProjectSettings.ts",
            "src/services/api/projectSettings.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "remove-project-members": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/repository.py",
            "app/services/projects/service.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/TeamSection.tsx",
            "src/features/project-settings/useProjectSettings.ts",
            "src/services/api/projectSettings.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "delete-project": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/repository.py",
            "app/services/projects/service.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/DeleteProjectSection.tsx",
            "src/features/project-settings/useProjectSettings.ts",
            "src/services/api/projectSettings.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "add-project": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/*",
            "app/schemas/project.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/projects/*",
            "src/pages/Dashboard/*",
            "src/services/api/projects.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "ai-summary": {
        "be_cov_include": [
            "app/routers/summary_router.py",
            "app/routers/project_ai_run_routes.py",
            "app/services/summaries/*",
            "app/services/ai/*",
            "app/schemas/summary.py",
            "app/error/summary.py",
        ],
        "fe_cov_include": [
            "src/pages/Summary/SummaryPage.tsx",
            "src/features/extraction/SummaryCard.tsx",
            "src/features/extraction/CheckpointCarousel.tsx",
            "src/features/extraction/checkpointFilter.ts",
            "src/features/extraction/useSummaryScreen.ts",
            "src/features/extraction/MarkdownDocument.tsx",
            "src/services/api/summary.ts",
            "src/services/api/dto/summary.dto.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "extract-task": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/routers/project_ai_run_routes.py",
            "app/services/extraction/*",
            "app/services/ai/*",
            "app/services/storage/*",
            "app/schemas/extraction.py",
            "app/error/extraction.py",
        ],
        "fe_cov_include": [
            "src/pages/Extraction/*",
            "src/features/extraction/*",
            "src/services/api/extraction.ts",
        ],
        "fe_cov_exclude": [
            "*.test.*",
            "*/index.ts",
            "src/features/extraction/SummaryCard.tsx",
            "src/features/extraction/CheckpointCarousel.tsx",
            "src/features/extraction/checkpointFilter.ts",
            "src/features/extraction/MarkdownDocument.tsx",
            "src/features/extraction/useSummaryScreen.ts",
        ],
    },
    "inchat-commands": {
        "be_cov_include": [
            "app/routers/discord_router.py",
            "app/routers/telegram_router.py",
            "app/services/messaging/*",
            "app/schemas/discord.py",
        ],
        "fe_cov_include": [],
        "fe_cov_exclude": [],
    },
    "manual-task-assignment": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
            "app/schemas/manual_tasks.py",
            "app/error/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/NewTaskModal.tsx",
            "src/features/tasks/TaskModal.tsx",
            "src/features/tasks/TaskFeedbackSection.tsx",
            "src/features/tasks/DeleteTaskConfirmModal.tsx",
            "src/features/tasks/ResendTaskModal.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/TaskCard.tsx",
            "src/features/tasks/logic.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "personal-task-creation": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
            "app/schemas/manual_tasks.py",
            "app/error/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/NewTaskModal.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/TaskCard.tsx",
            "src/features/tasks/logic.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "performance-review": {
        "be_cov_include": [
            "app/routers/performance_review_router.py",
            "app/services/performance_review/*",
            "app/schemas/performance_review.py",
        ],
        "fe_cov_include": [
            "src/features/performance-review/*",
            "src/pages/PerformanceReview/*",
            "src/services/api/performanceReview.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*TestUtils*", "*/index.ts"],
    },
    "proactive-notification": {
        "be_cov_include": [
            "app/routers/notification_router.py",
            "app/routers/reminder_router.py",
            "app/services/notifications/*",
            "app/services/reminders/*",
            "app/schemas/notification.py",
            "app/schemas/reminder.py",
            "app/error/reminder.py",
        ],
        "fe_cov_include": [
            "src/features/notifications/*",
            "src/pages/Notifications/*",
            "src/services/api/inbox.ts",
            "src/services/api/notifications.ts",
            "src/services/api/reminders.ts",
        ],
        "fe_cov_exclude": ["*.test.*", "*/index.ts"],
    },
    "review-rework-management": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
            "app/error/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/TaskEvaluation.tsx",
            "src/features/tasks/TaskModal.tsx",
            "src/features/tasks/StatusConfirmModal.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/logic.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "edit-task-detail-and-delete-task": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
            "app/error/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/TaskEditModal.tsx",
            "src/features/tasks/TaskModal.tsx",
            "src/features/tasks/DeleteTaskConfirmModal.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/logic.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "add-project-sprints": {
        "be_cov_include": [
            "app/routers/organize_router.py",
            "app/services/organization/*",
            "app/schemas/sprint.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/SprintSetupModals.tsx",
            "src/features/tasks/organizeBench.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/services/api/autoDivision.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "add-project-purposes": {
        "be_cov_include": [
            "app/routers/organize_router.py",
            "app/services/organization/*",
            "app/schemas/purpose.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/SprintSetupModals.tsx",
            "src/features/tasks/organizeBench.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/services/api/autoDivision.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "auto-division": {
        "be_cov_include": [
            "app/routers/organize_router.py",
            "app/services/organization/*",
            "app/services/ai/*",
            "app/schemas/sprint.py",
            "app/schemas/purpose.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/SprintProposalPanel.tsx",
            "src/features/tasks/PurposeProposalPanel.tsx",
            "src/features/tasks/organizeBench.tsx",
            "src/services/api/autoDivision.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "progress-tracking": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/KanbanColumns.tsx",
            "src/features/tasks/TaskCard.tsx",
            "src/features/tasks/logic.ts",
            "src/pages/Tasks/*",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
    "task-status-update": {
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/tasks/*",
            "app/schemas/task.py",
            "app/error/task.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/StatusConfirmModal.tsx",
            "src/features/tasks/TaskEvaluation.tsx",
            "src/features/tasks/KanbanColumns.tsx",
            "src/features/tasks/TaskCard.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/features/tasks/logic.ts",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": ["*.test.*"],
    },
}

DEFAULT_SPEC_WEIGHT = 45

SPEC_ESTIMATED_SECONDS: dict[str, int] = {
    "manual-task-assignment": 352,
    "performance-review": 233,
    "extract-task": 201,
    "add-project": 127,
    "auto-division": 126,
    "ai-summary": 85,
    "non-functional": 81,
    "review-rework-management": 77,
    "personal-task-creation": 68,
    "edit-task-detail-and-delete-task": 65,
    "add-project-sprints": 60,
    "proactive-notification": 53,
    "project-settings": 47,
    "delete-account": 46,
    "add-project-purposes": 43,
    "update-password": 41,
    "add-project-members": 37,
    "add-api-key": 37,
    "task-status-update": 33,
    "progress-tracking": 31,
    "register": 31,
    "forget-password": 29,
    "delete-project": 26,
    "remove-project-members": 24,
    "update-full-name": 19,
    "login": 17,
    "inchat-commands": 9,
}


def load_spec_timings(path: Path | None) -> dict[str, float]:
    """Load measured spec durations from spec-timings.json, returning {} if absent or invalid."""
    if path is None or not path.is_file():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"Warning: could not load timings file {path}: {exc}", file=sys.stderr)
        return {}
    if not isinstance(raw, dict):
        print(f"Warning: timings file {path} must be a JSON object.", file=sys.stderr)
        return {}
    timings: dict[str, float] = {}
    for key, val in raw.items():
        if isinstance(key, str) and isinstance(val, (int, float)) and not isinstance(val, bool) and val > 0:
            timings[key] = float(val)
    return timings


def _spec_weight(name: str, weights: dict[str, float] | None = None) -> float:
    if weights and name in weights:
        return float(weights[name])
    return float(SPEC_ESTIMATED_SECONDS.get(name, DEFAULT_SPEC_WEIGHT))


def sort_specs_by_weight(
    selected: list[tuple[str, str]],
    weights: dict[str, float] | None = None,
) -> list[tuple[str, str]]:
    """Sort specs descending by estimated duration (longest first, tie-break by name)."""
    return sorted(
        selected,
        key=lambda item: (-_spec_weight(item[0], weights), item[0]),
    )


def assign_shard(
    selected: list[tuple[str, str]],
    shard_index: int,
    shard_total: int,
    weights: dict[str, float] | None = None,
) -> list[tuple[str, str]]:
    """Partition selected specs into shard_total LPT-balanced buckets and return 1-indexed shard_index."""
    if shard_total < 1:
        raise ValueError(f"shard_total must be >= 1, got {shard_total}.")
    if not 1 <= shard_index <= shard_total:
        raise ValueError(f"shard_index must be between 1 and {shard_total}, got {shard_index}.")

    ordered = sort_specs_by_weight(selected, weights=weights)
    buckets: list[list[tuple[str, str]]] = [[] for _ in range(shard_total)]
    loads = [0.0] * shard_total

    for item in ordered:
        target_idx = min(range(shard_total), key=lambda idx: (loads[idx], idx))
        buckets[target_idx].append(item)
        loads[target_idx] += _spec_weight(item[0], weights)

    return buckets[shard_index - 1]

