"""Temporary compatibility exports; implementations live in feature repositories."""

from ..database.database_connection import get_db_connection
from .auth.repository import (query_username)
from .projects.repository import (add_project, get_roles, get_project_id, get_project_members, get_server_platform, get_project_sprint_names, get_project_purpose_descriptions, get_server_id, get_projects, get_role, check_project_existence, get_manager_id)
from .messaging.repository import (get_telegram_chat, add_temp_discord_servers, get_temp_discord_servers, get_telegram_message, get_telegram_attachment, delete_temp_discord_servers, delete_temp_telegram_groups, get_latest_extraction_time, get_user_id)
from .extraction.repository import (get_extracted_tasks, delete_extracted_task, delete_extracted_task_resource, get_extracted_task, edit_extracted_task, update_latest_extraction_time)
from .tasks.repository import (get_task_by_id, update_task_status_to_todo, update_task_status_atomic, get_project_tasks, add_task, update_task, get_task_assigned_time, get_tasks)
from .feedback.repository import (get_assignment_feedback, create_assignment_feedback, update_assignment_feedback, reply_to_assignment_feedback)
from .notifications.repository import (get_notifications, mark_all_notifications_read)
from .organization.repository import (_open_organize_connection, _require_project_exists, _validate_sprint_date_order, _require_valid_project_tasks, get_project_sprints, get_project_purposes, create_sprint, create_purpose, assign_tasks_to_sprint, assign_tasks_to_purpose, get_unsprinted_tasks, get_unpurposed_tasks, apply_sprint_proposal_to_db, apply_purpose_proposal_to_db)
