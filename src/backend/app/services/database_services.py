from ..database.database_connection import get_db_connection
import pandas as pd
import logging
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any, Union
from ..database.schema import ProjectMember, ExtractedTaskItem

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

                cursor.execute("DELETE FROM Temp_Discord_Server where user_id = ?", manager_id)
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
            cursor.execute("SELECT server_id, server_name FROM Temp_Discord_Server where user_id = ?", (user_id,))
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

def get_project_members_for_extraction(project_id: int) -> List[Dict[str, Any]]:
    """
    Truy vấn danh sách thành viên trong dự án để phục vụ mapping khi trích xuất công việc.
    Bảng: [Project_Member] JOIN [User]
    
    :param project_id: ID của Project
    :return: Danh sách thành viên gồm user_id, user_name, fullname, messaging_account_id
    """
    conn = get_db_connection()
    if not conn:
        logger.error("Không thể kết nối đến database.")
        return []

    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT u.[id], u.[user_name], u.[fullname], pm.[messaging_account_id], pm.[role_id]
            FROM [Project_Member] pm
            JOIN [User] u ON pm.[user_id] = u.[id]
            WHERE pm.[project_id] = ?
            """,
            project_id,
        )
        members = [
            {
                "user_id": row[0],
                "user_name": row[1],
                "fullname": row[2],
                "messaging_account_id": row[3],
                "role_id": row[4],
            }
            for row in cursor.fetchall()
        ]
        logger.info(f"Lấy được {len(members)} thành viên cho project {project_id}.")
        return members
    except Exception as e:
        logger.error(f"Lỗi khi lấy danh sách thành viên dự án {project_id}: {e}")
        return []
    finally:
        conn.close()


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

    conn = get_db_connection()
    if not conn:
        raise RuntimeError("Không thể kết nối đến database.")

    # Quản lý transaction nguyên tử
    conn.autocommit = False
    created_tasks = []

    try:
        cursor = conn.cursor()

        # Kiểm tra sự tồn tại của Project
        cursor.execute("SELECT [id] FROM [Project] WHERE [id] = ?", project_id)
        if not cursor.fetchone():
            raise ValueError(f"Dự án với ID = {project_id} không tồn tại trong hệ thống.")

        for item in tasks:
            # Hỗ trợ cả Pydantic Model lẫn dict
            if isinstance(item, ExtractedTaskItem):
                task_data = item.model_dump()
            else:
                task_data = dict(item)

            title = str(task_data.get("title", "")).strip()
            desc = str(task_data.get("description", "")).strip()
            if not title:
                raise ValueError("Tiêu đề công việc không được để trống.")

            full_description = f"{title}\n\n{desc}" if desc else title

            # Xác định user_id người nhận việc
            target_user_id = task_data.get("user_id")
            if not target_user_id and task_data.get("user_name"):
                cursor.execute("SELECT [id] FROM [User] WHERE [user_name] = ?", task_data["user_name"])
                user_row = cursor.fetchone()
                if user_row:
                    target_user_id = user_row[0]

            if not target_user_id:
                raise ValueError(f"Không xác định được người nhận việc (user_id hoặc user_name) cho task '{title}'.")

            # Xử lý due_date
            raw_due = task_data.get("due_date")
            if raw_due:
                try:
                    due_date = datetime.strptime(str(raw_due)[:10], "%Y-%m-%d")
                except Exception:
                    due_date = datetime.now() + timedelta(days=3)
            else:
                due_date = datetime.now() + timedelta(days=3)

            # Insert vào bảng [Task] dùng bảng tạm hứng ID an toàn khi có Trigger
            cursor.execute(
                """
                SET NOCOUNT ON;
                DECLARE @out TABLE (id INT);
                INSERT INTO [Task] (
                    [description], [assigned_time], [due_date], 
                    [status], [personal], [user_id], [project_id]
                )
                OUTPUT INSERTED.id INTO @out
                VALUES (?, GETDATE(), ?, ?, 0, ?, ?);
                SELECT id FROM @out;
                """,
                full_description,
                due_date,
                default_status,
                target_user_id,
                project_id,
            )
            inserted_row = cursor.fetchone()
            task_id = int(inserted_row[0]) if inserted_row and inserted_row[0] else None

            # Lưu tài nguyên/link đính kèm (nếu có)
            resources = task_data.get("resources") or []
            if task_id and resources:
                for link in resources:
                    if link and isinstance(link, str) and link.strip():
                        cursor.execute(
                            "INSERT INTO [Resource] ([link], [task_id]) VALUES (?, ?)",
                            link.strip(),
                            task_id,
                        )

            created_tasks.append({
                "id": f"TASK-{task_id}",
                "task_id": task_id,
                "project_id": project_id,
                "title": title,
                "description": desc,
                "user_id": target_user_id,
                "status": default_status,
                "due_date": due_date.strftime("%Y-%m-%d"),
                "resources": resources,
            })

        conn.commit()
        logger.info(f"Đã lưu thành công {len(created_tasks)} task vào project {project_id}.")
        return created_tasks

    except Exception as e:
        conn.rollback()
        logger.error(f"Lỗi khi lưu batch tasks cho project {project_id}: {e}")
        raise e
    finally:
        conn.close()


def accept_extracted_task(task_id: int, user_id: Optional[int] = None) -> bool:
    """
    Thành viên xác nhận nhận task (Phê duyệt Vòng 2):
    Chuyển trạng thái từ 'pending-accept' thành 'to-do' để task chính thức lên bảng Kanban.
    
    :param task_id: ID của Task cần chấp nhận
    :param user_id: ID của User (tùy chọn để kiểm tra bảo mật đúng người nhận việc)
    :return: True nếu cập nhật thành công
    """
    conn = get_db_connection()
    if not conn:
        raise RuntimeError("Không thể kết nối đến database.")

    try:
        cursor = conn.cursor()
        if user_id:
            cursor.execute(
                """
                UPDATE [Task]
                SET [status] = 'to-do'
                WHERE [id] = ? AND [user_id] = ? AND [status] = 'pending-accept'
                """,
                task_id,
                user_id,
            )
        else:
            cursor.execute(
                """
                UPDATE [Task]
                SET [status] = 'to-do'
                WHERE [id] = ? AND [status] = 'pending-accept'
                """,
                task_id,
            )

        if cursor.rowcount == 0:
            cursor.execute("SELECT [user_id], [status] FROM [Task] WHERE [id] = ?", task_id)
            row = cursor.fetchone()
            if not row:
                raise ValueError(f"Không tìm thấy Task ID = {task_id}.")

            task_owner_id, task_status = row[0], row[1]
            if user_id and task_owner_id != user_id:
                raise PermissionError(
                    f"Người dùng (User ID = {user_id}) không có quyền chấp nhận Task ID = {task_id} "
                    f"(Công việc này được giao cho User ID = {task_owner_id})."
                )

            if task_status == "to-do":
                return True
            raise ValueError(f"Task ID = {task_id} đang ở trạng thái '{task_status}', không thể chấp nhận lại.")

        logger.info(f"Task ID {task_id} đã được chấp nhận thành công.")
        return True
    finally:
        conn.close()


def get_project_tasks(project_id: int, status: Optional[str] = None) -> List[Dict[str, Any]]:
    """
    Lấy danh sách các Task của một Project từ Database (kèm thông tin user và resource).
    
    :param project_id: ID của Project
    :param status: Lọc theo trạng thái task (tùy chọn, ví dụ: 'to-do', 'pending-accept')
    :return: Danh sách task chi tiết
    """
    conn = get_db_connection()
    if not conn:
        return []

    try:
        cursor = conn.cursor()
        query = """
            SELECT t.[id], t.[description], t.[assigned_time], t.[due_date], 
                   t.[complete_time], t.[status], t.[personal], t.[parent_task_id], 
                   t.[user_id], u.[user_name], u.[fullname]
            FROM [Task] t
            LEFT JOIN [User] u ON t.[user_id] = u.[id]
            WHERE t.[project_id] = ?
        """
        params = [project_id]

        if status:
            query += " AND t.[status] = ?"
            params.append(status)

        query += " ORDER BY t.[id] DESC"
        cursor.execute(query, params)

        tasks = []
        for r in cursor.fetchall():
            tid = r[0]
            full_desc = r[1] or ""
            parts = full_desc.split("\n\n", 1)
            title = parts[0]
            desc = parts[1] if len(parts) > 1 else ""

            # Lấy resource liên quan
            cursor.execute("SELECT [link] FROM [Resource] WHERE [task_id] = ?", tid)
            resources = [res[0] for res in cursor.fetchall()]

            tasks.append({
                "id": f"TASK-{tid}",
                "task_id": tid,
                "project_id": project_id,
                "title": title,
                "description": desc,
                "user_id": r[8],
                "user_name": r[9],
                "fullname": r[10],
                "status": r[5],
                "due_date": r[3].strftime("%Y-%m-%d") if r[3] else None,
                "assigned_time": r[2].isoformat() if r[2] else None,
                "complete_time": r[4].isoformat() if r[4] else None,
                "is_personal": bool(r[6]),
                "parent_task_id": r[7],
                "resources": resources,
            })

        return tasks
    except Exception as e:
        logger.error(f"Lỗi khi truy vấn tasks cho project {project_id}: {e}")
        return []
    finally:
        conn.close()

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
                    "sender_id": row[1],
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
                "SELECT url FROM Telegram_Attachments WHERE message_id = ?",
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
            cursor.execute("DELETE FROM Temp_Discord_Server WHERE user_id = ?", (user_id,))
            conn.commit()
            logger.info(f"Temporary Discord servers cleared successfully for user_id: {user_id}")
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
            cursor.execute("DELETE FROM Temp_Telegram_Group WHERE chat_id = ?", (chat_id,))
            conn.commit()
            logger.info(f"Temporary Telegram groups cleared successfully for chat_id: {chat_id}")
        except Exception as e:
            conn.rollback()
            logger.error(f"Error clearing temporary Telegram groups: {e}")
        finally:
            conn.close()
