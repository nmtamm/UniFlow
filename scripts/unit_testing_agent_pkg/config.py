"""Repository paths and component test/coverage suite registry."""

from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "src" / "backend"
TELEGRAM_DIR = REPO_ROOT / "src" / "telegram_server"
FRONTEND_DIR = REPO_ROOT / "src" / "frontend"
DEFAULT_REPORT_DIR = REPO_ROOT / "reports" / "unit-tests"

BACKEND_EXCLUDED_TESTS = {"test_system_review_rework.py"}

FRONTEND_ALL_TEST_EXCLUDES = [
    "**/node_modules/**",
    "**/dist/**",
    "src/services/api/inbox.live.test.ts",
]

FRONTEND_ALL_COV_INCLUDES = ["src/**/*.{ts,tsx}"]

FRONTEND_ALL_COV_EXCLUDES = [
    "src/test/**",
    "src/types/**",
    "src/services/mock/**",
    "src/services/demo/**",
    "**/*.mock.*",
    "**/*.d.ts",
    "src/main.tsx",
    "**/index.ts",
    "**/*.test.*",
    "**/*TestUtils*",
]

COMPONENT_SUITES: dict[str, dict[str, list[str]]] = {
    "auth-account": {
        "be_tests": [
            "tests/test_unit_auth_api.py",
            "tests/test_unit_account_management.py",
            "tests/test_unit_full_name.py",
            "tests/test_unit_password_policy.py",
            "tests/test_unit_registration_limits.py",
            "tests/test_unit_registration_username.py",
            "tests/test_unit_auth_account.py",
        ],
        "be_cov_include": [
            "app/routers/auth_router.py",
            "app/services/auth/*",
            "app/schemas/auth.py",
            "app/error/auth.py",
        ],
        "fe_tests": [
            "src/features/auth/authModals.test.tsx",
            "src/features/auth/registration.test.tsx",
            "src/features/auth/registrationGuidance.test.ts",
            "src/features/account/account.test.tsx",
            "src/features/account/profileFullName.test.tsx",
            "src/components/ui/PasswordInput.test.tsx",
            "src/pages/Auth/AuthPage.test.tsx",
            "src/pages/Auth/LogoutPage.test.tsx",
            "src/services/api/auth.registration.test.ts",
            "src/utils/account.test.ts",
        ],
        "fe_cov_include": [
            "src/features/auth/**/*.{ts,tsx}",
            "src/features/account/**/*.{ts,tsx}",
            "src/services/api/auth.ts",
            "src/utils/account.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/index.ts"],
    },
    "add-project": {
        "be_tests": ["tests/test_unit_add_project.py"],
        "be_cov_include": [
            "app/routers/project_router.py",
            "app/services/projects/*",
            "app/schemas/project.py",
            "app/error/project.py",
        ],
        "fe_tests": [
            "src/features/projects/addProject.test.tsx",
            "src/features/projects/projectModals.test.tsx",
            "src/pages/Dashboard/DashboardPage.test.tsx",
        ],
        "fe_cov_include": [
            "src/features/projects/**/*.{ts,tsx}",
            "src/services/api/projects.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/index.ts"],
    },
    "ai-summary": {
        "be_tests": [
            "tests/test_unit_summary_api.py",
            "tests/test_unit_ai_summary.py",
        ],
        "be_cov_include": [
            "app/routers/summary_router.py",
            "app/services/summaries/service.py",
            "app/services/summaries/repository.py",
            "app/error/summary.py",
            "app/schemas/summary.py",
            "app/services/ai/gemini.py",
        ],
        "fe_tests": [
            "src/features/extraction/SummaryCard.test.tsx",
            "src/features/extraction/CheckpointCarousel.test.tsx",
            "src/features/extraction/useSummaryScreen.test.tsx",
            "src/services/api/summary.test.ts",
        ],
        "fe_cov_include": [
            "src/features/extraction/SummaryCard.tsx",
            "src/features/extraction/CheckpointCarousel.tsx",
            "src/features/extraction/useSummaryScreen.ts",
            "src/features/extraction/MarkdownDocument.tsx",
            "src/services/api/summary.ts",
            "src/dto/summary.dto.ts",
        ],
        "fe_cov_exclude": [],
    },
    "extract-task": {
        "be_tests": [
            "tests/test_unit_extraction_attachments.py",
            "tests/test_unit_extraction_attachment_service.py",
            "tests/test_unit_extraction_auto_service.py",
            "tests/test_unit_extraction_edit_api.py",
            "tests/test_unit_extraction_repository.py",
            "tests/test_unit_extraction_workflow_api.py",
            "tests/test_unit_backblaze_backend.py",
            "tests/test_unit_extraction.py",
        ],
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/services/extraction/*",
            "app/services/storage/*",
            "app/schemas/extraction.py",
            "app/error/extraction.py",
        ],
        "fe_tests": [
            "src/features/extraction/DeadlineRail.test.tsx",
            "src/features/extraction/ExtractedTaskList.test.tsx",
            "src/features/extraction/ExtractionControls.test.tsx",
            "src/features/extraction/ExtractionModals.test.tsx",
            "src/features/extraction/logic.test.ts",
            "src/pages/Extraction/ExtractionPage.test.tsx",
            "src/services/api/extraction.test.ts",
        ],
        "fe_cov_include": [
            "src/features/extraction/**/*.{ts,tsx}",
            "src/services/api/extraction.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/index.ts"],
    },
    "task-board": {
        "be_tests": [
            "tests/test_unit_manual_task_api.py",
            "tests/test_unit_manual_task_resources.py",
            "tests/test_unit_organize_api.py",
            "tests/test_unit_organization_repository.py",
            "tests/test_unit_proposal_workflow.py",
            "tests/test_unit_task_review_api.py",
            "tests/test_unit_review_rework_management.py",
            "tests/test_unit_review_rework.py",
            "tests/test_unit_task_board.py",
        ],
        "be_cov_include": [
            "app/routers/task_router.py",
            "app/routers/organize_router.py",
            "app/services/tasks/*",
            "app/services/organization/*",
            "app/schemas/task.py",
            "app/schemas/manual_tasks.py",
            "app/schemas/sprint.py",
            "app/error/task.py",
        ],
        "fe_tests": [
            "src/features/tasks/boardFocus.test.tsx",
            "src/features/tasks/boardWorkflows.test.tsx",
            "src/features/tasks/dnd.test.tsx",
            "src/features/tasks/logic.test.ts",
            "src/features/tasks/manualTaskModal.test.tsx",
            "src/features/tasks/spotlight.test.tsx",
            "src/features/tasks/taskDetail.test.tsx",
            "src/services/api/tasks.test.ts",
        ],
        "fe_cov_include": [
            "src/features/tasks/**/*.{ts,tsx}",
            "src/services/api/tasks.ts",
        ],
        "fe_cov_exclude": [
            "**/*.test.*",
            "**/*TestUtils*",
            "**/index.ts",
            "src/features/tasks/ExtractedCandidatePanel.tsx",
            "src/features/tasks/ExtractedTaskEditModal.tsx",
        ],
    },
    "performance-review": {
        "be_tests": [
            "tests/test_unit_feedback_repository.py",
            "tests/test_unit_performance_review_api.py",
            "tests/test_unit_performance_review.py",
        ],
        "be_cov_include": [
            "app/routers/performance_review_router.py",
            "app/services/performance_review/*",
            "app/schemas/performance_review.py",
        ],
        "fe_tests": [
            "src/features/performance-review/createCycle.test.tsx",
            "src/features/performance-review/cyclesOverview.test.tsx",
            "src/features/performance-review/FinalReport.test.tsx",
            "src/features/performance-review/logic.test.ts",
            "src/features/performance-review/managerCalibrationReminders.test.tsx",
            "src/features/performance-review/memberWorkspaceSkipped.test.tsx",
            "src/features/performance-review/resolveDeadline.test.tsx",
            "src/features/performance-review/usePerformanceReview.test.tsx",
            "src/pages/PerformanceReview/PerformanceReviewPage.test.tsx",
            "src/services/api/performanceReview.test.ts",
            "src/utils/download.test.ts",
        ],
        "fe_cov_include": [
            "src/features/performance-review/**/*.{ts,tsx}",
            "src/services/api/performanceReview.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/*TestUtils*", "**/index.ts"],
    },
    "notifications": {
        "be_tests": [
            "tests/test_unit_notification_repository.py",
            "tests/test_unit_proactive_notification.py",
            "tests/test_unit_reminder_api.py",
            "tests/test_unit_reminder_demo.py",
            "tests/test_unit_reminder_service.py",
        ],
        "be_cov_include": [
            "app/routers/notification_router.py",
            "app/routers/reminder_router.py",
            "app/services/notifications/*",
            "app/services/reminders/*",
            "app/schemas/notification.py",
            "app/schemas/reminder.py",
            "app/error/reminder.py",
        ],
        "fe_tests": [
            "src/features/notifications/checkIn.test.tsx",
            "src/features/notifications/inbox.test.tsx",
            "src/features/notifications/logic.test.ts",
            "src/features/notifications/NotificationsDrawer.test.tsx",
            "src/features/notifications/notificationsApi.test.ts",
            "src/features/notifications/useNotifications.test.tsx",
            "src/services/api/inbox.integration.test.ts",
            "src/services/api/reminders.test.ts",
        ],
        "fe_cov_include": [
            "src/features/notifications/**/*.{ts,tsx}",
            "src/services/api/inbox.ts",
            "src/services/api/notifications.ts",
            "src/services/api/reminders.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/index.ts"],
    },
    "inchat-commands": {
        "be_tests": [
            "tests/test_unit_inchat_commands.py",
            "tests/test_unit_messaging_repository.py",
            "tests/test_unit_messaging_service.py",
        ],
        "be_cov_include": [
            "app/routers/discord_router.py",
            "app/routers/telegram_router.py",
            "app/services/messaging/*",
            "app/schemas/discord.py",
        ],
        "fe_tests": [],
        "fe_cov_include": [],
        "fe_cov_exclude": [],
    },
    "project-settings": {
        "be_tests": [
            "tests/test_unit_project_settings_api.py",
            "tests/test_unit_project_byo_llm.py",
            "tests/test_unit_project_settings.py",
        ],
        "be_cov_include": [
            "app/routers/project_ai_key_router.py",
            "app/routers/project_ai_run_routes.py",
            "app/routers/project_router.py",
            "app/services/projects/*",
            "app/schemas/project.py",
        ],
        "fe_tests": [
            "src/features/project-settings/aiLimits.test.tsx",
            "src/features/project-settings/apiKey.test.tsx",
            "src/features/project-settings/logic.test.ts",
            "src/features/project-settings/projectSettings.test.tsx",
            "src/pages/ProjectSettings/ProjectSettingsPage.test.tsx",
            "src/services/api/projectSettings.test.ts",
        ],
        "fe_cov_include": [
            "src/features/project-settings/**/*.{ts,tsx}",
            "src/services/api/projectSettings.ts",
            "src/services/api/projectApiKey.ts",
        ],
        "fe_cov_exclude": ["**/*.test.*", "**/index.ts"],
    },
    "calendar": {
        "be_tests": [],
        "be_cov_include": [],
        "fe_tests": [
            "src/features/calendar/calendar.test.tsx",
            "src/features/calendar/logic.test.ts",
        ],
        "fe_cov_include": ["src/features/calendar/**/*.{ts,tsx}"],
        "fe_cov_exclude": ["**/*.test.*", "**/*TestUtils*", "**/index.ts"],
    },
}

COMPONENT_CHOICES = [*COMPONENT_SUITES.keys(), "all"]
