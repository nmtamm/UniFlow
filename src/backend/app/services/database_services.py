from ..database.database_connection import get_db_connection
import pandas as pd
import logging
from datetime import date, datetime, timedelta
from typing import Optional, List, Dict, Any, Union
from fastapi import HTTPException
from ..schemas.project import ProjectMember
from .extraction_repository import ExtractionRepository
from ..schemas.task import (
    TaskResponse,
    Message,
    GeminiResponse,
    ExtractedTask,
    ExtractedTaskResponse,
    ExtractedTaskItem,
)
from ..schemas.purpose import Purpose
from ..schemas.sprint import Sprint
from ..schemas.notification import Notification, NotificationResponse
from ..schemas.assignment_feedback import AssignmentFeedback, AssignmentFeedbackResponse

logger = logging.getLogger(__name__)


def query_username(query: str):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                "select user_name from [User] where user_name like ?", (f"%{query}%",)
            )
            usernames = [row[0] for row in cursor.fetchall()]
            logger.info(f"Usernames matching '{query}': {usernames}")
            return usernames
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()

def add_project(name: str, server_id: str, platform: str, members: list[ProjectMember]):
    conn = get_db_connection()

    if conn:
        try:
            refined_members = []
            manager_id = None
            for member in members:

                print(
                    f"Member: user_name={member.user_name}, messaging_account_id={member.messaging_account_id}, role={member.role}"
                )

                cursor = conn.cursor()
                cursor.execute(
                    "SELECT id FROM [User] WHERE user_name = ?", member.user_name
                )
                row = cursor.fetchone()
                if row is None:
                    raise ValueError(
                        f"User '{member.user_name}' not found in the database."
                    )
                user_id = row[0]
                print(f"User ID for '{member.user_name}': {user_id}")
                refined_members.append(
                    {
                        "user_id": user_id,
                        "messaging_account_id": member.messaging_account_id,
                        "role": member.role,
                    }
                )

            if platform.lower() not in ["discord", "telegram"]:
                raise ValueError("Invalid platform. Must be 'discord' or 'telegram'.")
            platform = platform.lower().capitalize()
            cursor = conn.cursor()
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO Project (name, server_id, platform)
                VALUES (?, ?, ?)
                SELECT CAST(SCOPE_IDENTITY() AS INT);
            """,
                (name, server_id, platform),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"Failed to insert project '{name}' into the database. No changes made."
                )
                return False
            project_id = cursor.fetchone()[0]
            conn.commit()
            logger.info(f"Project '{name}' added successfully.")

            for member in refined_members:
                cursor.execute(
                    "INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id) VALUES (?, ?, ?, ?)",
                    (
                        project_id,
                        member["user_id"],
                        member["messaging_account_id"],
                        member["role"],
                    ),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert member {member['user_id']} into Project_Member for project '{name}'. No changes made."
                    )
                    return False
            conn.commit()
            logger.info(f"Project members for project '{name}' added successfully.")

            # Delete temporary Discord servers after adding the project
            if platform == "Discord":
                # Get manager id
                manager_id = None
                for member in refined_members:
                    if member["role"] == 1:
                        manager_id = member["user_id"]
                        break
                if manager_id is None:
                    raise ValueError("No manager found in the project members.")

                success = delete_temp_discord_servers(manager_id)
                if not success:
                    logger.warning(
                        f"No temporary Discord servers found for manager_id {manager_id}. No changes made."
                    )
                    return False

            elif platform == "Telegram":
                success = delete_temp_telegram_groups(server_id)
                if not success:
                    logger.warning(
                        f"No temporary Telegram groups found for chat_id {server_id}. No changes made."
                    )
                    return False

            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error adding project '{name}': {e}")
        finally:
            conn.close()


def get_roles():
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM Role")
            roles = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
            logger.info(f"Roles retrieved successfully: {roles}")
            return roles
        except Exception as e:
            logger.error(f"Error retrieving roles: {e}")
        finally:
            conn.close()


def get_telegram_chat(payload_token: str):
    conn = get_db_connection()

    if conn:
        try:
            query = "/start@uniflow1_bot " + payload_token
            cursor = conn.cursor()
            cursor.execute(
                "select top 1 chat_id from Telegram_Message where content = ? order by id desc",
                query,
            )
            row = cursor.fetchone()
            if not row:
                logger.info(f"No chat_id found for payload_token: {payload_token}")
                return None

            chat_id = row[0]
            logger.info(
                f"Retrieved chat_id: {chat_id} for payload_token: {payload_token}"
            )
            cursor.execute(
                "select chat_name, user_id, user_name, role from Temp_Telegram_Group where chat_id = ?",
                chat_id,
            )
            rows = cursor.fetchall()
            if not rows:
                logger.info(f"No members found for chat_id: {chat_id}")
                return None
            members = set()
            for row in rows:
                members.add((row[1], row[2], row[3]))  # user_id, user_name, role
            members = [
                {"id": user_id, "name": user_name, "roles": [role]}
                for user_id, user_name, role in members
            ]

            return {"chat_id": chat_id, "chat_name": rows[0][0], "members": members}

        except Exception as e:
            logger.error(f"Error checking bot status: {e}")
        finally:
            conn.close()


def add_temp_discord_servers(servers: list[dict], user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            for server in servers:
                cursor.execute(
                    "INSERT INTO Temp_Discord_Server (user_id, server_id, server_name) VALUES (?, ?, ?)",
                    (user_id, server["id"], server["name"]),
                )
            conn.commit()
            logger.info(f"Temporary Discord servers added successfully: {servers}")
        except Exception as e:
            conn.rollback()
            logger.error(f"Error adding temporary Discord servers: {e}")
        finally:
            conn.close()


def get_temp_discord_servers(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT server_id, server_name FROM Temp_Discord_Server where user_id = ?",
                (user_id,),
            )
            servers = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
            logger.info(f"Temporary Discord servers retrieved successfully: {servers}")
            return servers
        except Exception as e:
            logger.error(f"Error retrieving temporary Discord servers: {e}")
        finally:
            conn.close()


# =============================================================================
# TASK EXTRACTION DATABASE SERVICES
# (Thao tác Database phục vụ quy trình trích xuất và phân công công việc)
# =============================================================================

_extraction_repo = ExtractionRepository()


def get_project_members_for_extraction(project_id: int) -> List[Dict[str, Any]]:
    """
    Truy vấn danh sách thành viên trong dự án để phục vụ mapping khi trích xuất công việc.
    Bảng: [Project_Member] JOIN [User]

    :param project_id: ID của Project
    :return: Danh sách thành viên gồm user_id, user_name, fullname, messaging_account_id
    """
    try:
        with _extraction_repo.connection() as conn:
            return _extraction_repo.get_project_members(conn, project_id)
    except Exception as e:
        logger.error(f"Lỗi khi lấy danh sách thành viên dự án {project_id}: {e}")
        return []


def save_extracted_tasks(
    project_id: int,
    tasks: List[Union[ExtractedTaskItem, Dict[str, Any]]],
    default_status: str = "pending-accept",
) -> List[Dict[str, Any]]:
    """
    Lưu danh sách công việc đã được trích xuất và phê duyệt vào Database.
    Sử dụng Transaction nguyên tử để đảm bảo toàn vẹn.

    Bảng tác động:
    - [Task]: Lưu task mới với status 'pending-accept' (hoặc giá trị truyền vào)
    - [Resource]: Lưu các đường link/tài liệu đính kèm liên quan đến task

    :param project_id: ID của Project
    :param tasks: Danh sách các task (mỗi task chứa title, description, user_id hoặc user_name, due_date, resources)
    :param default_status: Trạng thái khởi tạo của task (mặc định 'pending-accept' theo quy trình 2 vòng duyệt)
    :return: Danh sách các task đã tạo kèm task_id
    """
    if not tasks:
        return []

    with _extraction_repo.connection() as conn:
        conn.autocommit = False
        try:
            created = _extraction_repo.save_extracted_tasks(
                conn, project_id, tasks, default_status
            )
            conn.commit()
            return created
        except Exception as e:
            conn.rollback()
            logger.error(f"Lỗi khi lưu batch tasks cho project {project_id}: {e}")
            raise e


def accept_extracted_task(task_id: int, user_id: Optional[int] = None) -> bool:
    """
    Thành viên xác nhận nhận task (Phê duyệt Vòng 2):
    Chuyển trạng thái từ 'pending-accept' thành 'to-do' để task chính thức lên bảng Kanban.

    :param task_id: ID của Task cần chấp nhận
    :param user_id: ID của User (tùy chọn để kiểm tra bảo mật đúng người nhận việc)
    :return: True nếu cập nhật thành công
    """
    with _extraction_repo.connection() as conn:
        return _extraction_repo.accept_extracted_task(conn, task_id, user_id)


def get_task_by_id(task_id: int) -> Optional[TaskResponse]:
    """Retrieve task details and attached resources by task_id."""
    conn = get_db_connection()
    if not conn:
        return None
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT
                t.[id], t.[title], t.[description], t.[due_date],
                t.[personal], t.[user_id], t.[project_id],
                t.[sprint_id], t.[purpose_id], t.[status],
                t.[assigned_time], r.[url], t.[parent_task_id],
                t.[review]
            FROM [Task] t
            LEFT JOIN [Resource] r ON r.[task_id] = t.[id]
            WHERE t.[id] = ?
            """,
            task_id,
        )
        rows = cursor.fetchall()
        if not rows:
            return None

        first = rows[0]
        attachments = [r[11] for r in rows if r[11]]
        assigned_time = (
            first[10].isoformat() if hasattr(first[10], "isoformat") else first[10]
        )
        due_date = (
            first[3].isoformat() if hasattr(first[3], "isoformat") else str(first[3])
        )
        return TaskResponse(
            id=int(first[0]),
            title=first[1] or "",
            description=first[2] or "",
            assigned_time=assigned_time,
            due_date=due_date,
            personal=bool(first[4]) if first[4] is not None else False,
            user_id=int(first[5]),
            project_id=int(first[6]),
            sprint_id=first[7],
            purpose_id=first[8],
            attachments=attachments,
            status=first[9],
            parent_task_id=first[12],
            review=first[13] if len(first) > 13 else None,
        )
    except Exception as e:
        logger.error(f"Error retrieving task {task_id}: {e}")
        return None
    finally:
        conn.close()


def update_task_status_to_todo(task_id: int) -> bool:
    """Update task status from 'pending-accept' to 'to-do'."""
    conn = get_db_connection()
    if not conn:
        return False
    conn.autocommit = False
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE [Task]
            SET [status] = 'to-do'
            WHERE [id] = ? AND [status] = 'pending-accept'
            """,
            task_id,
        )
        if cursor.rowcount > 0:
            conn.commit()
            return True
        conn.rollback()
        return False
    except Exception as e:
        conn.rollback()
        logger.error(f"Error updating task {task_id} to to-do: {e}")
        return False
    finally:
        conn.close()


def update_task_status_atomic(
    task_id: int,
    expected_status: str,
    new_status: str,
    review: Optional[str] = None,
) -> bool:
    """Atomically update task status checking expected_status for optimistic locking."""
    conn = get_db_connection()
    if not conn:
        return False
    conn.autocommit = False
    try:
        cursor = conn.cursor()
        if new_status == "done":
            cursor.execute(
                """
                SELECT 1
                FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                WHERE [id] = ? AND [status] = ?
                """,
                task_id,
                expected_status,
            )
            if not cursor.fetchone():
                conn.rollback()
                return False
            cursor.execute(
                """
                SELECT 1
                FROM [Task] WITH (UPDLOCK, HOLDLOCK)
                WHERE [parent_task_id] = ? AND [status] <> 'done'
                """,
                task_id,
            )
            if cursor.fetchone():
                conn.rollback()
                return False
        cursor.execute(
            """
            UPDATE [Task]
            SET [status] = ?,
                [complete_time] = CASE WHEN ? = 'done' THEN GETDATE() ELSE [complete_time] END,
                [review] = CASE
                    WHEN ? = 'done' AND ? IS NOT NULL THEN ?
                    WHEN ? = 'done' THEN NULL
                    ELSE [review]
                END
            WHERE [id] = ? AND [status] = ?
            """,
            new_status,
            new_status,
            new_status,
            review,
            review,
            new_status,
            task_id,
            expected_status,
        )
        if cursor.rowcount > 0:
            conn.commit()
            return True
        conn.rollback()
        return False
    except Exception as e:
        conn.rollback()
        logger.error(f"Error atomically updating task {task_id} status: {e}")
        return False
    finally:
        conn.close()


def get_project_tasks(
    project_id: int, status: Optional[str] = None
) -> List[Dict[str, Any]]:
    """
    Lấy danh sách các Task của một Project từ Database (kèm thông tin user và resource).

    :param project_id: ID của Project
    :param status: Lọc theo trạng thái task (tùy chọn, ví dụ: 'to-do', 'pending-accept')
    :return: Danh sách task chi tiết
    """
    try:
        with _extraction_repo.connection() as conn:
            return _extraction_repo.get_project_tasks(conn, project_id, status)
    except Exception as e:
        logger.error(f"Lỗi khi truy vấn tasks cho project {project_id}: {e}")
        return []


# =============================================================================
# MESAGE DATABASE SERVICES
# (Thao tác Database phục vụ quy trình trích những tin nhắn trong các nền tảng)
# =============================================================================


def get_telegram_message(chat_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, sender_id, content, timestamp FROM Telegram_Message WHERE chat_id = ? ORDER BY timestamp DESC",
                (chat_id,),
            )
            messages = [
                {
                    "id": row[0],
                    "sender_id": str(row[1]),
                    "content": row[2],
                    "timestamp": row[3],
                }
                for row in cursor.fetchall()
            ]
            return messages
        except Exception as e:
            logger.error(
                f"Error retrieving Telegram messages for chat_id {chat_id}: {e}"
            )
        finally:
            conn.close()


def get_telegram_attachment(message_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT url FROM Temp_Telegram_Resource WHERE message_id = ?",
                (message_id,),
            )
            attachments = [row[0] for row in cursor.fetchall()]
            if attachments is None:
                logger.info(f"No attachments found for message_id {message_id}")
                return None
            logger.info(
                f"Telegram attachments retrieved successfully for message_id {message_id}: {attachments}"
            )
            return attachments
        except Exception as e:
            logger.error(
                f"Error retrieving Telegram attachments for message_id {message_id}: {e}"
            )
        finally:
            conn.close()


def delete_temp_discord_servers(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Discord_Server WHERE user_id = ?", (user_id,)
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No temporary Discord servers found for user_id {user_id}. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Temporary Discord servers cleared successfully for user_id: {user_id}"
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error clearing temporary Discord servers: {e}")
            return False
        finally:
            conn.close()


def delete_temp_telegram_groups(chat_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Clearing temporary Telegram groups for chat_id: {chat_id}")
            chat_id = int(chat_id)
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Telegram_Group WHERE chat_id = ?", (chat_id,)
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No temporary Telegram groups found for chat_id {chat_id}. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Temporary Telegram groups cleared successfully for chat_id: {chat_id}"
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error clearing temporary Telegram groups: {e}")
            return False
        finally:
            conn.close()


def update_latest_extraction_time(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Updating latest extraction time for server_id: {server_id}")
            # convert latest_extraction_time to datetime object
            latest_extraction_time = pd.Timestamp.now(tz="UTC")
            cursor = conn.cursor()
            cursor.execute(
                "UPDATE Project SET latest_extraction_time = ? WHERE server_id = ?",
                (latest_extraction_time, server_id),
            )
        except Exception as e:
            conn.rollback()
            logger.error(f"Error updating latest extraction time: {e}")
        finally:
            conn.close()


def get_latest_extraction_time(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving latest extraction time for server_id: {server_id}")
            cursor = conn.cursor()
            logger.info(
                f"Executing query to get latest extraction time for server_id: {server_id}"
            )
            cursor.execute(
                "SELECT latest_extraction_time FROM Project WHERE server_id = ?",
                (server_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(
                    f"No latest extraction time found for server_id: {server_id}"
                )
                return None
            logger.info("row: " + str(row))

            latest_extraction_time = row[0]
            logger.info(
                f"Latest extraction time retrieved successfully for server_id {server_id}: {latest_extraction_time}"
            )
            # Turn into string before return
            return (
                latest_extraction_time.isoformat() if latest_extraction_time else None
            )
        except Exception as e:
            logger.error(
                f"Error retrieving latest extraction time for server_id {server_id}: {e}"
            )
        finally:
            conn.close()


def get_server_platform(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving platform for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT platform FROM Project WHERE id = ?",
                (project_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No platform found for project_id: {project_id}")
                return None
            platform = row[0]
            logger.info(
                f"Platform retrieved successfully for project_id {project_id}: {platform}"
            )
            return platform
        except Exception as e:
            logger.error(f"Error retrieving platform for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_project_sprint_names(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving sprints for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT name FROM Sprint WHERE project_id = ?",
                (project_id,),
            )
            sprints = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Sprints retrieved successfully for project_id {project_id}: {sprints}"
            )
            return sprints
        except Exception as e:
            logger.error(f"Error retrieving sprints for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_project_purpose_descriptions(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving purposes for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT description FROM Purpose WHERE project_id = ?",
                (project_id,),
            )
            purposes = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Purposes retrieved successfully for project_id {project_id}: {purposes}"
            )
            return purposes
        except Exception as e:
            logger.error(f"Error retrieving purposes for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_server_id(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving server_id for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT server_id FROM Project WHERE id = ?",
                (project_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No server_id found for project_id: {project_id}")
                return None
            server_id = row[0]
            logger.info(
                f"server_id retrieved successfully for project_id {project_id}: {server_id}"
            )
            return server_id
        except Exception as e:
            logger.error(f"Error retrieving server_id for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_projects(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving projects for user_id: {user_id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT p.id, p.name, p.platform
                FROM Project p
                JOIN Project_Member pm ON p.id = pm.project_id
                WHERE pm.user_id = ?
                """,
                (user_id,),
            )
            projects = [
                {"id": row[0], "name": row[1], "platform": row[2]}
                for row in cursor.fetchall()
            ]
            logger.info(
                f"Projects retrieved successfully for user_id {user_id}: {projects}"
            )
            for project in projects:
                project_id = project["id"]
                cursor.execute(
                    "SELECT name FROM Sprint WHERE project_id = ?", (project_id,)
                )
                sprints = [row[0] for row in cursor.fetchall()]
                project["sprints"] = sprints

                cursor.execute(
                    "SELECT description FROM Purpose WHERE project_id = ?",
                    (project_id,),
                )
                purposes = [row[0] for row in cursor.fetchall()]
                project["purposes"] = purposes
            return projects
        except Exception as e:
            logger.error(f"Error retrieving projects for user_id {user_id}: {e}")
        finally:
            conn.close()


def get_role(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Retrieving role for user_id: {user_id} in project_id: {project_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT r.name
                FROM Role r
                JOIN Project_Member pm ON r.id = pm.role_id
                WHERE pm.user_id = ? AND pm.project_id = ?
                """,
                (user_id, project_id),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(
                    f"No role found for user_id: {user_id} in project_id: {project_id}"
                )
                return None
            role_name = row[0]
            logger.info(
                f"Role retrieved successfully for user_id {user_id} in project_id {project_id}: {role_name}"
            )
            return role_name
        except Exception as e:
            logger.error(
                f"Error retrieving role for user_id {user_id} in project_id {project_id}: {e}"
            )
        finally:
            conn.close()


def save_extracted_task(task: ExtractedTask, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Saving extracted task: {task}")
            purpose_id = None
            sprint_id = None
            cursor = conn.cursor()

            if task.purpose:
                # Get the purpose_id

                cursor.execute(
                    "SELECT id FROM Purpose WHERE project_id = ? AND description = ?",
                    (project_id, task.purpose),
                )
                purpose_row = cursor.fetchone()
                if purpose_row is None:
                    raise ValueError(
                        f"Purpose '{task.purpose}' not found for project_id {project_id}"
                    )
                purpose_id = purpose_row[0]
            if task.sprint:
                # Get the sprint_id
                cursor.execute(
                    "SELECT id FROM Sprint WHERE project_id = ? AND name = ?",
                    (project_id, task.sprint),
                )
                sprint_row = cursor.fetchone()
                if sprint_row is None:
                    raise ValueError(
                        f"Sprint '{task.sprint}' not found for project_id {project_id}"
                    )
                sprint_id = sprint_row[0]
            if task.user_id:
                # Get the user_id
                cursor.execute(
                    "SELECT user_id FROM Project_Member WHERE project_id = ? AND messaging_account_id = ?",
                    (project_id, task.user_id),
                )
                id_row = cursor.fetchone()
                if id_row is None:
                    logger.warning(
                        f"User with messaging_account_id '{task.user_id}' not found in project_id {project_id}. Task will be saved without user assignment."
                    )
                    user_id = None
                else:
                    user_id = id_row[0]
            else:
                user_id = None

            # Keep assigned_time null since it should be set only when the task is accepted by member
            task.assigned_time = None

            # Convert assigned_time and due_date to datetime objects if they are strings
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO Temp_Extracted_Task
                (title, project_id, description, assigned_time, due_date, user_id, sprint_id, purpose_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (
                    task.title,
                    project_id,
                    task.description,
                    task.assigned_time,
                    task.due_date,
                    user_id,
                    sprint_id,
                    purpose_id,
                ),
            )

            # Get the newly inserted task_id
            task_id = cursor.fetchone()[0]

            conn.commit()

            # Save the attachments for the task
            save_extracted_task_resource(task_id, task.attachments)

            logger.info(f"Extracted tasks saved successfully.")
        except Exception as e:
            conn.rollback()
            logger.error(f"Error saving extracted tasks: {e}")
            conn.close()


def save_extracted_task_resource(task_id: int, resource_url: list[str]):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Saving extracted task resources for task_id: {task_id}")
            cursor = conn.cursor()
            for url in resource_url:
                cursor.execute(
                    "insert into Temp_Extracted_Task_Resource (extracted_task_id, url) values (?, ?)",
                    (task_id, url),
                )
            conn.commit()
            logger.info(
                f"Extracted task resources saved successfully for task_id: {task_id}"
            )
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error saving extracted task resources for task_id {task_id}: {e}"
            )
        finally:
            conn.close()


def get_extracted_tasks(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving extracted tasks for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                select id, title, project_id, description, due_date, user_id, sprint_id, purpose_id
                from Temp_Extracted_Task
                where project_id = ?
                """,
                (project_id,),
            )
            tasks = []
            for row in cursor.fetchall():
                task = {
                    "id": row[0],
                    "title": row[1],
                    "project_id": row[2],
                    "description": row[3],
                    "due_date": row[4],
                    "user_id": row[5],
                    "sprint_id": row[6],
                    "purpose_id": row[7],
                }
                tasks.append(task)

            for task in tasks:
                cursor.execute(
                    "SELECT url FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                    (task["id"],),
                )
                attachments = [row[0] for row in cursor.fetchall()]
                task["attachments"] = attachments
            return tasks
        except Exception as e:
            logger.error(
                f"Error retrieving extracted tasks for project_id {project_id}: {e}"
            )
        finally:
            conn.close()


def get_project_id(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving project_id for server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id FROM Project WHERE server_id = ?",
                (server_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No project_id found for server_id: {server_id}")
                return None
            project_id = row[0]
            logger.info(
                f"project_id retrieved successfully for server_id {server_id}: {project_id}"
            )
            return project_id
        except Exception as e:
            logger.error(f"Error retrieving project_id for server_id {server_id}: {e}")
        finally:
            conn.close()


def get_project_members(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Retrieving project members with details for project_id: {project_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT pm.user_id, u.user_name, u.fullname
                FROM Project_Member pm
                JOIN [User] u ON pm.user_id = u.id
                WHERE pm.project_id = ?
                """,
                (project_id,),
            )
            members = [
                {
                    "user_id": row[0],
                    "username": row[1],
                    "fullname": row[2],
                }
                for row in cursor.fetchall()
            ]
            logger.info(
                f"Project members with details retrieved successfully for project_id {project_id}: {members}"
            )
            return members
        except Exception as e:
            logger.error(
                f"Error retrieving project members with details for project_id {project_id}: {e}"
            )
        finally:
            conn.close()


def add_task(task: TaskResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Adding new task: {task}")

            # Turn assigned_time and due_date into datetime objects if they are strings
            # Assigned time = current time
            task.assigned_time = datetime.now()

            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            if task.sprint_id == 0:
                task.sprint_id = None
            if task.purpose_id == 0:
                task.purpose_id = None

            cursor = conn.cursor()
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO Task (title, description, assigned_time, due_date, personal, user_id, project_id, sprint_id, purpose_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (
                    task.title,
                    task.description,
                    task.assigned_time,
                    task.due_date,
                    task.personal,
                    task.user_id,
                    task.project_id,
                    task.sprint_id,
                    task.purpose_id,
                ),
            )
            task_id = cursor.fetchone()[0]
            if cursor.rowcount == 0:
                logger.warning(
                    f"Failed to insert task '{task.title}' into the database. No changes made."
                )
                return False

            conn.commit()

            for attachment_url in task.attachments:
                cursor.execute(
                    "INSERT INTO Resource (task_id, url) VALUES (?, ?)",
                    (task_id, attachment_url),
                )
                if cursor.rowcount == 0:
                    logger.warning(
                        f"Failed to insert resource '{attachment_url}' for task_id {task_id}. No changes made."
                    )
                    return False

            logger.info(f"Task added successfully with id: {task_id}")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error adding new task: {e}")
            return False
        finally:
            conn.close()


def delete_extracted_task(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Deleting extracted task with id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Extracted_Task WHERE id = ?",
                (task_id,),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No extracted task found with id {task_id} to delete. No changes made."
                )
                return False
            conn.commit()

            logger.info(f"Extracted task with id {task_id} deleted successfully.")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error deleting extracted task with id {task_id}: {e}")
            return False
        finally:
            conn.close()


def delete_extracted_task_resource(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Deleting extracted task resources for task_id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                (task_id,),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No extracted task resources found for task_id {task_id} to delete. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Extracted task resources for task_id {task_id} deleted successfully."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error deleting extracted task resources for task_id {task_id}: {e}"
            )
            return False
        finally:
            conn.close()


def get_extracted_task(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving extracted task with id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT title, description, assigned_time, due_date, user_id, project_id, sprint_id, purpose_id
                FROM Temp_Extracted_Task
                WHERE id = ?
                """,
                (task_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No extracted task found with id: {task_id}")
                return None

            task = {
                "title": row[0],
                "description": row[1],
                "assigned_time": row[2],
                "due_date": row[3],
                "user_id": row[4],
                "project_id": row[5],
                "sprint_id": row[6],
                "purpose_id": row[7],
                "personal": False,  # default value
            }

            cursor.execute(
                "SELECT url FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                (task_id,),
            )
            attachments = [row[0] for row in cursor.fetchall()]
            task["attachments"] = attachments

            # convert assigned_time and due_date to ISO format strings
            if task["assigned_time"]:
                task["assigned_time"] = task["assigned_time"].isoformat()
            if task["due_date"]:
                task["due_date"] = task["due_date"].isoformat()

            task["personal"] = False

            # Form into Task object
            task = TaskResponse(
                title=task["title"],
                description=task["description"],
                assigned_time=task["assigned_time"],
                due_date=task["due_date"],
                user_id=task["user_id"],
                project_id=task["project_id"],
                sprint_id=task["sprint_id"],
                purpose_id=task["purpose_id"],
                attachments=task["attachments"],
                personal=task["personal"],
                id=task_id,
                status="",
            )

            logger.info(f"Extracted task retrieved successfully: {task}")
            return task
        except Exception as e:
            logger.error(f"Error retrieving extracted task with id {task_id}: {e}")
        finally:
            conn.close()


def edit_extracted_task(task: ExtractedTaskResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Editing extracted task with id: {task.id}")

            # Turn assigned_time and due_date into datetime objects if they are strings
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            if task.sprint_id == 0:
                task.sprint_id = None
            if task.purpose_id == 0:
                task.purpose_id = None

            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Temp_Extracted_Task
                SET title = ?, description = ?, due_date = ?, user_id = ?, sprint_id = ?, purpose_id = ?
                WHERE id = ?
                """,
                (
                    task.title,
                    task.description,
                    task.due_date,
                    task.user_id,
                    task.sprint_id,
                    task.purpose_id,
                    task.id,
                ),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No extracted task found with id {task.id} to edit. No changes made."
                )
                return False

            conn.commit()
            logger.info(f"Extracted task with id {task.id} edited successfully.")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error editing extracted task with id {task.id}: {e}")
            return False
        finally:
            conn.close()


def get_project_tasks(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()

            cursor.execute(
                """
                SELECT
                    t.id, t.title, t.description, t.due_date,
                    t.personal, t.user_id, t.project_id,
                    t.sprint_id, t.purpose_id, t.status,
                    t.assigned_time,
                    r.url,
                    t.parent_task_id,
                    t.review
                FROM Task t
                LEFT JOIN Resource r ON r.task_id = t.id
                WHERE t.project_id = ?
                ORDER BY t.id
                """,
                (project_id,),
            )

            tasks_dict = {}

            for row in cursor.fetchall():
                task_id = row[0]

                if task_id not in tasks_dict:
                    tasks_dict[task_id] = {
                        "id": row[0],
                        "title": row[1],
                        "description": row[2],
                        "due_date": row[3].isoformat() if row[3] else None,
                        "personal": row[4],
                        "user_id": row[5],
                        "project_id": row[6],
                        "sprint_id": row[7],
                        "purpose_id": row[8],
                        "status": row[9],
                        "assigned_time": row[10].isoformat() if row[10] else None,
                        "parent_task_id": row[12] if len(row) > 12 else None,
                        "review": row[13] if len(row) > 13 else None,
                        "attachments": [],
                    }

                if row[11] is not None:
                    tasks_dict[task_id]["attachments"].append(row[11])

            return [TaskResponse(**task) for task in tasks_dict.values()]

        except Exception as e:
            logger.error(f"Error retrieving tasks for project_id {project_id}: {e}")
            raise

        finally:
            conn.close()

    return []


def get_project_sprints(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving sprints for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, name, description, start_date, end_date FROM Sprint WHERE project_id = ?",
                (project_id,),
            )
            sprints = [
                Sprint(
                    id=row[0],
                    name=row[1],
                    description=row[2],
                    start_date=row[3].isoformat() if row[3] else None,
                    end_date=row[4].isoformat() if row[4] else None,
                    project_id=project_id,
                )
                for row in cursor.fetchall()
            ]
            logger.info(
                f"Sprints retrieved successfully for project_id {project_id}: {sprints}"
            )
            return sprints
        except Exception as e:
            logger.error(f"Error retrieving sprints for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_project_purposes(project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving purposes for project_id: {project_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id, description FROM Purpose WHERE project_id = ?",
                (project_id,),
            )
            purposes = [
                Purpose(
                    id=row[0],
                    description=row[1],
                    project_id=project_id,
                )
                for row in cursor.fetchall()
            ]
            logger.info(
                f"Purposes retrieved successfully for project_id {project_id}: {purposes}"
            )
            return purposes
        except Exception as e:
            logger.error(f"Error retrieving purposes for project_id {project_id}: {e}")
        finally:
            conn.close()


def get_notifications(user_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()

            cursor.execute(
                """
                SELECT
                    nu.notification_id,
                    n.content,
                    n.date,
                    n.project_id,
                    n.task_id,
                    n.event,
                    nu.status,
                    t.title,
                    t.due_date,
                    t.status,
                    af.id AS feedback_id,
                    af.reason AS feedback_reason
                FROM Notification_User nu
                JOIN Notification n
                    ON nu.notification_id = n.id
                LEFT JOIN [Task] t
                    ON n.task_id = t.id
                OUTER APPLY (
                    SELECT TOP 1 af.id, af.reason
                    FROM Feedback af
                    WHERE af.task_id = n.task_id
                    ORDER BY af.id DESC
                ) af
                WHERE nu.user_id = ?
                """,
                (user_id,),
            )

            notifications = []

            for row in cursor.fetchall():
                unread = row[6] == "unread"
                task_status = row[9] if row[9] else "unknown"

                feedback_id = (
                    row[10]
                    if row[5] == "feedback" or task_status == "pending-accept"
                    else None
                )

                kind = "feedback" if row[5] == "feedback" else "task"

                manager_id = get_manager_id(user_id, row[3])

                notification = Notification(
                    id=row[0],
                    user_id=user_id,
                    project_id=row[3],
                    task_id=row[4],
                    created_at=row[2].isoformat() if row[2] else None,
                    unread=unread,
                    task_title=row[7],
                    due_date=row[8].isoformat() if row[8] else None,
                    kind=kind,
                    event=row[5],
                    actor_id=manager_id,
                    note=row[1],
                    feedback_id=feedback_id,
                    feedback_reason=row[11],
                )

                notifications.append(notification)
            return notifications

        except Exception as e:
            logger.error(f"Error retrieving notifications for user_id {user_id}: {e}")
            raise

        finally:
            conn.close()

    return []


def get_manager_id(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT u.id
                FROM [User] u
                JOIN Project_Member pm ON u.id = pm.user_id
                JOIN Role r ON pm.role_id = r.id
                WHERE pm.project_id = ? AND r.name = 'Manager'
                """,
                (project_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No manager found for project_id: {project_id}")
                return None
            manager_id = row[0]
            return manager_id
        except Exception as e:
            logger.error(
                f"Error retrieving manager id for project_id {project_id}: {e}"
            )
        finally:
            conn.close()


def get_assignment_feedback():
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving assignment feedback")
            cursor = conn.cursor()
            cursor.execute("""
                SELECT id, task_id, member_feedback, manager_response, reason, requested_due_date, status
                FROM Feedback
                """)
            feedbacks = []
            for row in cursor.fetchall():
                # Get project_id
                cursor.execute(
                    "SELECT project_id, user_id FROM Task WHERE id = ?", (row[1],)
                )
                project_row = cursor.fetchone()
                project_id = project_row[0] if project_row else None
                requester_id = project_row[1] if project_row else None

                feedback = AssignmentFeedback(
                    id=row[0],
                    task_id=row[1],
                    project_id=project_id,
                    requester_id=requester_id,
                    reason=row[4],
                    member_feedback=row[2],
                    manager_response=row[3],
                    requested_due_date=row[5].isoformat() if row[5] else None,
                    status=row[6],
                )
                logger.info(f"Retrieved assignment feedback: {feedback}")
                feedbacks.append(feedback)
            return feedbacks
        except Exception as e:
            logger.error(f"Error retrieving assignment feedback: {e}")
        finally:
            conn.close()


def create_assignment_feedback(feedback: AssignmentFeedbackResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Creating assignment feedback: {feedback}")
            cursor = conn.cursor()
            cursor.execute(
                """
                SET NOCOUNT ON;
                INSERT INTO Feedback (task_id, member_feedback, manager_response, reason, requested_due_date, status)
                VALUES (?, ?, ?, ?, ?, ?)
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                (
                    feedback.task_id,
                    feedback.member_feedback,
                    feedback.manager_response,
                    feedback.reason,
                    feedback.requested_due_date,
                    feedback.status,
                ),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"Failed to insert assignment feedback for task_id {feedback.task_id}. No changes made."
                )
                return False
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error creating assignment feedback: {e}")
            return False
        finally:
            conn.close()


def update_task(task: TaskResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Updating task with id: {task.id}")

            # If task.assigned_time is None, do not update it
            if task.assigned_time is None:
                task.assigned_time = get_task_assigned_time(task.id)

            # Turn assigned_time and due_date into datetime objects if they are strings
            if isinstance(task.assigned_time, str):
                task.assigned_time = datetime.fromisoformat(task.assigned_time)
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            if task.sprint_id == 0:
                task.sprint_id = None
            if task.purpose_id == 0:
                task.purpose_id = None

            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Task
                SET title = ?, description = ?, assigned_time = ?, due_date = ?, personal = ?, user_id = ?, project_id = ?, sprint_id = ?, purpose_id = ?, status = ?, review = ?
                WHERE id = ?
                """,
                (
                    task.title,
                    task.description,
                    task.assigned_time,
                    task.due_date,
                    task.personal,
                    task.user_id,
                    task.project_id,
                    task.sprint_id,
                    task.purpose_id,
                    task.status,
                    task.review,
                    task.id,
                ),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No task found with id {task.id} to update. No changes made."
                )
                return False
            conn.commit()
            logger.info(f"Task with id {task.id} updated successfully.")
            return True
        except Exception as e:
            conn.rollback()
            logger.error(f"Error updating task with id {task.id}: {e}")
            return False
        finally:
            conn.close()


def update_assignment_feedback(feedback: AssignmentFeedbackResponse):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Updating assignment feedback with id: {feedback.id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Feedback
                SET task_id = ?, member_feedback = ?, manager_response = ?, reason = ?, requested_due_date = ?, status = ?
                WHERE id = ?
                """,
                (
                    feedback.task_id,
                    feedback.member_feedback,
                    feedback.manager_response,
                    feedback.reason,
                    feedback.requested_due_date,
                    feedback.status,
                    feedback.id,
                ),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No assignment feedback found with id {feedback.id} to update. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Assignment feedback with id {feedback.id} updated successfully."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error updating assignment feedback with id {feedback.id}: {e}"
            )
            return False
        finally:
            conn.close()


def mark_all_notifications_read(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Marking all notifications as read for user_id: {user_id} and project_id: {project_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Notification_User
                SET status = 'read'
                WHERE user_id = ? AND notification_id IN (
                    SELECT n.id
                    FROM Notification n
                    WHERE n.project_id = ?
                )
                """,
                (user_id, project_id),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No notifications found for user_id {user_id} and project_id {project_id} to mark as read. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"All notifications marked as read for user_id {user_id} and project_id {project_id}."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error marking all notifications as read for user_id {user_id} and project_id {project_id}: {e}"
            )
            return False
        finally:
            conn.close()


def get_task_assigned_time(task_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving assigned_time for task_id: {task_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT assigned_time FROM Task WHERE id = ?",
                (task_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No task found with id: {task_id}")
                return None
            assigned_time = row[0]
            logger.info(
                f"assigned_time retrieved successfully for task_id {task_id}: {assigned_time}"
            )
            return assigned_time
        except Exception as e:
            logger.error(f"Error retrieving assigned_time for task_id {task_id}: {e}")
        finally:
            conn.close()


def reply_to_assignment_feedback(
    assignment_feedback_id: int, manager_response: str, status: str
):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Replying to assignment feedback with id: {assignment_feedback_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                UPDATE Feedback
                SET manager_response = ?, status = ?
                WHERE id = ?
                """,
                (
                    manager_response,
                    status,
                    assignment_feedback_id,
                ),
            )
            if cursor.rowcount == 0:
                logger.warning(
                    f"No assignment feedback found with id {assignment_feedback_id} to reply. No changes made."
                )
                return False
            conn.commit()
            logger.info(
                f"Assignment feedback with id {assignment_feedback_id} replied successfully."
            )
            return True
        except Exception as e:
            conn.rollback()
            logger.error(
                f"Error replying to assignment feedback with id {assignment_feedback_id}: {e}"
            )
            return False
        finally:
            conn.close()


def get_tasks(user_id: int, project_id: int):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving tasks for user_id: {user_id}")
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT id, title, description, due_date, status
                FROM Task
                WHERE user_id = ? AND project_id = ?
                """,
                (user_id, project_id),
            )
            tasks = []
            # return in dd-mm-yyyy format
            for row in cursor.fetchall():
                task = {
                    "id": row[0],
                    "title": row[1],
                    "description": row[2],
                    "due_date": row[3].strftime("%d/%m/%Y") if row[3] else None,
                    "status": row[4],
                }
                tasks.append(task)
            logger.info(f"Tasks retrieved successfully for user_id {user_id}: {tasks}")
            return tasks
        except Exception as e:
            logger.error(f"Error retrieving tasks for user_id {user_id}: {e}")
        finally:
            conn.close()


def get_user_id(social_account_id: str, server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(
                f"Retrieving user_id for social_account_id: {social_account_id} and server_id: {server_id}"
            )
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT u.id
                FROM [User] u
                JOIN Project_Member pm ON u.id = pm.user_id
                JOIN Project p ON pm.project_id = p.id
                WHERE pm.messaging_account_id = ? AND p.server_id = ?
                """,
                (social_account_id, server_id),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(
                    f"No user found with social_account_id: {social_account_id} and server_id: {server_id}"
                )
                return None
            user_id = row[0]
            logger.info(
                f"user_id retrieved successfully for social_account_id {social_account_id} and server_id {server_id}: {user_id}"
            )
            return user_id
        except Exception as e:
            logger.error(
                f"Error retrieving user_id for social_account_id {social_account_id} and server_id {server_id}: {e}"
            )
        finally:
            conn.close()

def check_project_existence(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Checking existence of project with server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT COUNT(*) FROM Project WHERE server_id = ?",
                (server_id,),
            )
            count = cursor.fetchone()[0]
            exists = count > 0
            logger.info(
                f"Project existence check for server_id {server_id}: {'exists' if exists else 'does not exist'}"
            )
            return exists
        except Exception as e:
            logger.error(f"Error checking project existence for server_id {server_id}: {e}")
        finally:
            conn.close()


# =============================================================================
# Sprint & Purpose creation, assignment, and AI proposal persistence
# =============================================================================


def _open_organize_connection():
    conn = get_db_connection()
    if conn is None:
        raise HTTPException(status_code=503, detail="Database connection is unavailable.")
    return conn


def _require_project_exists(cursor, project_id: int) -> None:
    cursor.execute("SELECT 1 FROM [Project] WHERE [id] = ?", (project_id,))
    if cursor.fetchone() is None:
        raise HTTPException(status_code=404, detail=f"Project {project_id} not found.")


def _validate_sprint_date_order(start_date: str, end_date: str) -> None:
    try:
        start = date.fromisoformat(str(start_date)[:10])
        end = date.fromisoformat(str(end_date)[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail="Sprint dates must be valid YYYY-MM-DD values."
        ) from exc
    if end < start:
        raise HTTPException(
            status_code=400, detail="End date must be on or after start date."
        )


def _require_valid_project_tasks(cursor, project_id: int, task_ids: list[int]) -> list[int]:
    unique_ids = list(dict.fromkeys(int(tid) for tid in task_ids))
    if not unique_ids:
        return []
    placeholders = ",".join("?" for _ in unique_ids)
    cursor.execute(
        f"SELECT [id] FROM [Task] WHERE [project_id] = ? AND [personal] = 0 AND [id] IN ({placeholders})",
        (project_id, *unique_ids),
    )
    found_ids = {int(row[0]) for row in cursor.fetchall()}
    missing = [tid for tid in unique_ids if tid not in found_ids]
    if missing:
        raise HTTPException(
            status_code=404,
            detail=f"Official task(s) {missing} not found in project {project_id}.",
        )
    return unique_ids


def create_sprint(
    project_id: int,
    name: str,
    description: Optional[str],
    start_date: str,
    end_date: str,
) -> Sprint:
    """Insert a new row into [Sprint] for `project_id` and return the created `Sprint`."""
    _validate_sprint_date_order(start_date, end_date)
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            """
            SET NOCOUNT ON;
            INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id])
            VALUES (?, ?, ?, ?, ?);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """,
            (name, description, start_date, end_date, project_id),
        )
        sprint_id = int(cursor.fetchone()[0])
        conn.commit()
        return Sprint(
            id=sprint_id,
            name=name,
            description=description,
            start_date=start_date,
            end_date=end_date,
            project_id=project_id,
        )
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def create_purpose(project_id: int, description: str) -> Purpose:
    """Insert a new row into [Purpose] for `project_id` and return the created `Purpose`."""
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            """
            SET NOCOUNT ON;
            INSERT INTO [Purpose] ([description], [project_id])
            VALUES (?, ?);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """,
            (description, project_id),
        )
        purpose_id = int(cursor.fetchone()[0])
        conn.commit()
        return Purpose(id=purpose_id, description=description, project_id=project_id)
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def assign_tasks_to_sprint(project_id: int, sprint_id: int, task_ids: list[int]) -> None:
    """Assign official tasks in `project_id` to `sprint_id`."""
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            "SELECT 1 FROM [Sprint] WHERE [id] = ? AND [project_id] = ?",
            (sprint_id, project_id),
        )
        if cursor.fetchone() is None:
            raise HTTPException(
                status_code=404,
                detail=f"Sprint {sprint_id} not found in project {project_id}.",
            )
        unique_ids = _require_valid_project_tasks(cursor, project_id, task_ids)
        if unique_ids:
            placeholders = ",".join("?" for _ in unique_ids)
            cursor.execute(
                f"UPDATE [Task] SET [sprint_id] = ? WHERE [project_id] = ? AND [personal] = 0 AND [id] IN ({placeholders})",
                (sprint_id, project_id, *unique_ids),
            )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def assign_tasks_to_purpose(project_id: int, purpose_id: int, task_ids: list[int]) -> None:
    """Assign official tasks in `project_id` to `purpose_id`."""
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            "SELECT 1 FROM [Purpose] WHERE [id] = ? AND [project_id] = ?",
            (purpose_id, project_id),
        )
        if cursor.fetchone() is None:
            raise HTTPException(
                status_code=404,
                detail=f"Purpose {purpose_id} not found in project {project_id}.",
            )
        unique_ids = _require_valid_project_tasks(cursor, project_id, task_ids)
        if unique_ids:
            placeholders = ",".join("?" for _ in unique_ids)
            cursor.execute(
                f"UPDATE [Task] SET [purpose_id] = ? WHERE [project_id] = ? AND [personal] = 0 AND [id] IN ({placeholders})",
                (purpose_id, project_id, *unique_ids),
            )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_unsprinted_tasks(project_id: int) -> list[dict[str, Any]]:
    """Fetch all official tasks (`personal = 0`) in `project_id` where `sprint_id IS NULL`."""
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            """
            SELECT [id], [title], [description], [due_date], [status], [purpose_id]
            FROM [Task]
            WHERE [project_id] = ? AND [personal] = 0 AND [sprint_id] IS NULL
            ORDER BY [due_date] ASC, [id] ASC
            """,
            (project_id,),
        )
        return [
            {
                "id": int(row[0]),
                "title": row[1],
                "description": row[2],
                "due_date": row[3].isoformat() if hasattr(row[3], "isoformat") else row[3],
                "status": row[4],
                "purpose_id": row[5],
            }
            for row in cursor.fetchall()
        ]
    finally:
        conn.close()


def get_unpurposed_tasks(project_id: int) -> list[dict[str, Any]]:
    """Fetch all official tasks (`personal = 0`) in `project_id` where `purpose_id IS NULL`."""
    conn = _open_organize_connection()
    try:
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        cursor.execute(
            """
            SELECT [id], [title], [description], [due_date], [status], [sprint_id]
            FROM [Task]
            WHERE [project_id] = ? AND [personal] = 0 AND [purpose_id] IS NULL
            ORDER BY [id] ASC
            """,
            (project_id,),
        )
        return [
            {
                "id": int(row[0]),
                "title": row[1],
                "description": row[2],
                "due_date": row[3].isoformat() if hasattr(row[3], "isoformat") else row[3],
                "status": row[4],
                "sprint_id": row[5],
            }
            for row in cursor.fetchall()
        ]
    finally:
        conn.close()


def apply_sprint_proposal_to_db(
    project_id: int,
    sprints: list[dict[str, Any]],
    assignments: list[dict[str, Any]],
) -> None:
    """Atomically apply an approved AI sprint proposal in a single transaction."""
    conn = _open_organize_connection()
    try:
        conn.autocommit = False
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        key_to_id: dict[str, int] = {}
        for sprint in sprints:
            if sprint.get("sprint_id") is not None:
                sid = int(sprint["sprint_id"])
                cursor.execute(
                    "SELECT 1 FROM [Sprint] WHERE [id] = ? AND [project_id] = ?",
                    (sid, project_id),
                )
                if cursor.fetchone() is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Sprint {sid} not found in project {project_id}.",
                    )
                key_to_id[sprint["sprint_key"]] = sid
            else:
                _validate_sprint_date_order(sprint["start_date"], sprint["end_date"])
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id])
                    VALUES (?, ?, ?, ?, ?);
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                    """,
                    (
                        sprint["name"],
                        sprint.get("description"),
                        sprint["start_date"],
                        sprint["end_date"],
                        project_id,
                    ),
                )
                key_to_id[sprint["sprint_key"]] = int(cursor.fetchone()[0])

        for item in assignments:
            sprint_key = item.get("sprint_key")
            if not sprint_key:
                continue
            if sprint_key not in key_to_id:
                raise HTTPException(
                    status_code=400, detail=f"Unknown sprint_key '{sprint_key}'."
                )
            cursor.execute(
                "UPDATE [Task] SET [sprint_id] = ? WHERE [id] = ? AND [project_id] = ? AND [personal] = 0 AND [sprint_id] IS NULL",
                (key_to_id[sprint_key], int(item["task_id"]), project_id),
            )
            if cursor.rowcount == 0:
                raise HTTPException(
                    status_code=409,
                    detail=f"Task {item['task_id']} was already assigned to a sprint or does not exist.",
                )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def apply_purpose_proposal_to_db(
    project_id: int,
    purposes: list[dict[str, Any]],
    assignments: list[dict[str, Any]],
) -> None:
    """Atomically apply an approved AI purpose proposal in a single transaction."""
    conn = _open_organize_connection()
    try:
        conn.autocommit = False
        cursor = conn.cursor()
        _require_project_exists(cursor, project_id)
        key_to_id: dict[str, int] = {}
        for purpose in purposes:
            if purpose.get("purpose_id") is not None:
                pid = int(purpose["purpose_id"])
                cursor.execute(
                    "SELECT 1 FROM [Purpose] WHERE [id] = ? AND [project_id] = ?",
                    (pid, project_id),
                )
                if cursor.fetchone() is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Purpose {pid} not found in project {project_id}.",
                    )
                key_to_id[purpose["purpose_key"]] = pid
            else:
                cursor.execute(
                    """
                    SET NOCOUNT ON;
                    INSERT INTO [Purpose] ([description], [project_id])
                    VALUES (?, ?);
                    SELECT CAST(SCOPE_IDENTITY() AS INT);
                    """,
                    (purpose["description"], project_id),
                )
                key_to_id[purpose["purpose_key"]] = int(cursor.fetchone()[0])

        for item in assignments:
            purpose_key = item.get("purpose_key")
            if not purpose_key:
                continue
            if purpose_key not in key_to_id:
                raise HTTPException(
                    status_code=400, detail=f"Unknown purpose_key '{purpose_key}'."
                )
            cursor.execute(
                "UPDATE [Task] SET [purpose_id] = ? WHERE [id] = ? AND [project_id] = ? AND [personal] = 0 AND [purpose_id] IS NULL",
                (key_to_id[purpose_key], int(item["task_id"]), project_id),
            )
            if cursor.rowcount == 0:
                raise HTTPException(
                    status_code=409,
                    detail=f"Task {item['task_id']} was already assigned to a purpose or does not exist.",
                )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()