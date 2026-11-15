from ..database.database_connection import get_db_connection
import pandas as pd
import logging
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any, Union
from ..database.schema import ProjectMember, ExtractedTaskItem
from .extraction_repository import ExtractionRepository
from ..schemas.task import Task, Message, GeminiResponse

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
                INSERT INTO Project (name, server_id, platform)
                OUTPUT INSERTED.id
                VALUES (?, ?, ?)
            """,
                (name, server_id, platform),
            )
            if cursor.rowcount == 0:
                raise ValueError(
                    f"Failed to insert project '{name}' into the database."
                )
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

                cursor.execute(
                    "DELETE FROM Temp_Discord_Server where user_id = ?", manager_id
                )
                conn.commit()
                logger.info("Temporary Discord servers deleted successfully.")

            elif platform == "Telegram":
                cursor.execute(
                    "DELETE FROM Temp_Telegram_Group where chat_id = ?", server_id
                )
                conn.commit()
                logger.info("Temporary Telegram groups deleted successfully.")

            return {
                "success": True,
                "message": f"Project '{name}' added successfully.",
                "project_id": project_id,
            }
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
            logger.info(f"Retrieved members for chat_id: {chat_id}: {members}")

            return {"chat_id": chat_id, "chat_name": rows[0][0], "members": members}

        except Exception as e:
            logger.error(f"Error checking bot status: {e}")
        finally:
            conn.close()


def add_temp_discord_servers(servers: list[dict], user_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Adding temporary Discord servers for user_id: {user_id}")
            user_id = int(user_id)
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


def get_temp_discord_servers(user_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving temporary Discord servers for user_id: {user_id}")
            user_id = int(user_id)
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
            logger.info(
                f"Telegram messages retrieved successfully for chat_id {chat_id}: {messages}"
            )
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


def delete_temp_discord_servers(user_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Clearing temporary Discord servers for user_id: {user_id}")
            user_id = int(user_id)
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM Temp_Discord_Server WHERE user_id = ?", (user_id,)
            )
            conn.commit()
            logger.info(
                f"Temporary Discord servers cleared successfully for user_id: {user_id}"
            )
        except Exception as e:
            conn.rollback()
            logger.error(f"Error clearing temporary Discord servers: {e}")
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
            conn.commit()
            logger.info(
                f"Temporary Telegram groups cleared successfully for chat_id: {chat_id}"
            )
        except Exception as e:
            conn.rollback()
            logger.error(f"Error clearing temporary Telegram groups: {e}")
        finally:
            conn.close()


def update_latest_extraction_time(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Updating latest extraction time for server_id: {server_id}")
            # convert latest_extraction_time to datetime object
            latest_extraction_time = pd.Timestamp.now()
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


def get_server_platform(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving platform for server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT platform FROM Project WHERE server_id = ?",
                (server_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No platform found for server_id: {server_id}")
                return None
            platform = row[0]
            logger.info(
                f"Platform retrieved successfully for server_id {server_id}: {platform}"
            )
            return platform
        except Exception as e:
            logger.error(f"Error retrieving platform for server_id {server_id}: {e}")
        finally:
            conn.close()


def get_project_sprints(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving sprints for server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id from Project where server_id = ?",
                (server_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No project found for server_id: {server_id}")
                return None

            project_id = row[0]
            cursor.execute(
                "SELECT name FROM Sprint WHERE project_id = ?",
                (project_id,),
            )
            sprints = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Sprints retrieved successfully for server_id {server_id}: {sprints}"
            )
            return sprints
        except Exception as e:
            logger.error(f"Error retrieving sprints for server_id {server_id}: {e}")
        finally:
            conn.close()


def get_project_purposes(server_id: str):
    conn = get_db_connection()

    if conn:
        try:
            logger.info(f"Retrieving purposes for server_id: {server_id}")
            cursor = conn.cursor()
            cursor.execute(
                "SELECT id from Project where server_id = ?",
                (server_id,),
            )
            row = cursor.fetchone()
            if row is None:
                logger.info(f"No project found for server_id: {server_id}")
                return None

            project_id = row[0]
            cursor.execute(
                "SELECT description FROM Purpose WHERE project_id = ?",
                (project_id,),
            )
            purposes = [row[0] for row in cursor.fetchall()]
            logger.info(
                f"Purposes retrieved successfully for server_id {server_id}: {purposes}"
            )
            return purposes
        except Exception as e:
            logger.error(f"Error retrieving purposes for server_id {server_id}: {e}")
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


def save_extracted_task(task: Task, project_id: int):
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
            if task.sprint_id:
                # Get the sprint_id
                cursor.execute(
                    "SELECT id FROM Sprint WHERE project_id = ? AND name = ?",
                    (project_id, task.sprint_id),
                )
                sprint_row = cursor.fetchone()
                if sprint_row is None:
                    raise ValueError(
                        f"Sprint '{task.sprint_id}' not found for project_id {project_id}"
                    )
                sprint_id = sprint_row[0]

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
            user_id = id_row[0]

            # Convert assigned_time and due_date to datetime objects if they are strings
            if isinstance(task.assigned_time, str):
                task.assigned_time = datetime.fromisoformat(task.assigned_time)
            if isinstance(task.due_date, str):
                task.due_date = datetime.fromisoformat(task.due_date)

            cursor.execute(
                """
                INSERT INTO Temp_Extracted_Task
                (project_id, description, assigned_time, due_date, user_id, sprint_id, purpose_id)
                OUTPUT INSERTED.id
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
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
                select id, project_id, description, due_date, user_id, sprint_id, purpose_id
                from Temp_Extracted_Task
                where project_id = ?
                """,
                (project_id,),
            )
            tasks = []
            for row in cursor.fetchall():
                task = {
                    "id": row[0],
                    "project_id": row[1],
                    "description": row[2],
                    "due_date": row[3],
                    "user_id": row[4],
                    "sprint_id": row[5],
                    "purpose_id": row[6],
                }
                tasks.append(task)

            for task in tasks:
                cursor.execute(
                    "SELECT url FROM Temp_Extracted_Task_Resource WHERE extracted_task_id = ?",
                    (task["id"],),
                )
                attachments = [row[0] for row in cursor.fetchall()]
                task["attachments"] = attachments

            logger.info(
                f"Extracted tasks retrieved successfully for project_id {project_id}: {tasks}"
            )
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
