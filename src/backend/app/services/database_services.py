from ..database.database_connection import get_db_connection
import pandas as pd
import logging
from ..database.schema import ProjectMember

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
