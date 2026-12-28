"""Repository paths and component coverage scopes for system test execution."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
E2E_DIR = ROOT / "e2e"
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
    "project-settings": {
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/*",
            "app/schemas/project.py",
            "app/error/project.py",
        ],
        "fe_cov_include": [
            "src/features/project-settings/*",
            "src/pages/ProjectSettings/*",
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
    "add-project-sprint-and-purpose": {
        "be_cov_include": [
            "app/routers/organize_router.py",
            "app/services/organization/*",
            "app/schemas/sprint.py",
            "app/schemas/purpose.py",
        ],
        "fe_cov_include": [
            "src/features/tasks/SprintSetupModals.tsx",
            "src/features/tasks/organizeBench.tsx",
            "src/features/tasks/TaskBoardView.tsx",
            "src/services/api/autoDivision.ts",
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
