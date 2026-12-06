"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging

from ...database.database_connection import get_db_connection

logger = logging.getLogger(__name__)


class MessagingRepository:
    """Database-backed persistence operations for messaging integrations."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    def get_telegram_chat(self, payload_token: str):
        conn = self.connection_factory()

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
                    members.add((row[1], row[2], row[3]))
                members = [
                    {"id": user_id, "name": user_name, "roles": [role]}
                    for user_id, user_name, role in members
                ]

                return {"chat_id": chat_id, "chat_name": rows[0][0], "members": members}

            except Exception as e:
                logger.error(f"Error checking bot status: {e}")
            finally:
                conn.close()

    def get_telegram_admins(self, chat_id: str):
        conn = self.connection_factory()
        if conn is None:
            raise RuntimeError("Database is unavailable.")

        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT [user_id], [user_name], [role]
                FROM [Temp_Telegram_Group]
                WHERE [chat_id] = ?
                  AND LOWER([role]) IN ('administrator', 'creator')
                ORDER BY [id]
                """,
                int(chat_id),
            )
            admins_by_id = {}
            for user_id, name, role in cursor.fetchall():
                member_id = str(user_id)
                admins_by_id[member_id] = {
                    "id": member_id,
                    "name": name,
                    "roles": [role],
                }
            return list(admins_by_id.values()) or None
        except Exception:
            logger.exception(
                "Error retrieving cached Telegram administrators for chat_id %s",
                chat_id,
            )
            raise
        finally:
            conn.close()

    def add_temp_discord_servers(self, servers: list[dict], user_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                for server in servers:
                    cursor.execute(
                        "INSERT INTO Temp_Discord_Server (user_id, server_id, server_name) VALUES (?, ?, ?)",
                        (user_id, server["id"], server["name"]),
                    )
                conn.commit()
            except Exception as e:
                conn.rollback()
                logger.error(f"Error adding temporary Discord servers: {e}")
            finally:
                conn.close()

    def get_temp_discord_servers(self, user_id: int):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT server_id, server_name FROM Temp_Discord_Server where user_id = ?",
                    (user_id,),
                )
                servers = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
                return servers
            except Exception as e:
                logger.error(f"Error retrieving temporary Discord servers: {e}")
            finally:
                conn.close()

    def get_telegram_message(self, chat_id: int):
        conn = self.connection_factory()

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

    def get_telegram_attachment(self, message_id: int):
        conn = self.connection_factory()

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
                return attachments
            except Exception as e:
                logger.error(
                    f"Error retrieving Telegram attachments for message_id {message_id}: {e}"
                )
            finally:
                conn.close()

    def delete_temp_discord_servers(self, user_id: int):
        conn = self.connection_factory()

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
                return True
            except Exception as e:
                conn.rollback()
                logger.error(f"Error clearing temporary Discord servers: {e}")
                return False
            finally:
                conn.close()

    def delete_temp_telegram_groups(self, chat_id: str):
        conn = self.connection_factory()

        if conn:
            try:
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
                return True
            except Exception as e:
                conn.rollback()
                logger.error(f"Error clearing temporary Telegram groups: {e}")
                return False
            finally:
                conn.close()

    def get_latest_extraction_time(self, server_id: str):
        conn = self.connection_factory()

        if conn:
            try:
                cursor = conn.cursor()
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

                latest_extraction_time = row[0]
                return (
                    latest_extraction_time.isoformat()
                    if latest_extraction_time
                    else None
                )
            except Exception as e:
                logger.error(
                    f"Error retrieving latest extraction time for server_id {server_id}: {e}"
                )
            finally:
                conn.close()

    # def get_user_id(self, social_account_id: str, server_id: str):
    #     conn = self.connection_factory()

    #     if conn:
    #         try:
    #             cursor = conn.cursor()
    #             cursor.execute(
    #                 """
    #                 SELECT u.id
    #                 FROM [User] u
    #                 JOIN Project_Member pm ON u.id = pm.user_id
    #                 JOIN Project p ON pm.project_id = p.id
    #                 WHERE pm.messaging_account_id = ? AND p.server_id = ?
    #                 """,
    #                 (social_account_id, server_id),
    #             )
    #             row = cursor.fetchone()
    #             if row is None:
    #                 logger.info(
    #                     f"No user found with social_account_id: {social_account_id} and server_id: {server_id}"
    #                 )
    #                 return None
    #             return row[0]
    #         except Exception as e:
    #             logger.error(
    #                 f"Error retrieving user_id for social_account_id {social_account_id} and server_id {server_id}: {e}"
    #             )
    #         finally:
    #             conn.close()
