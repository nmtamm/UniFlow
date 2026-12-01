"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from ...database.database_connection import get_db_connection

logger = logging.getLogger(__name__)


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
