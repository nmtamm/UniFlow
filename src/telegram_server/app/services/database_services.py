from ..database.database_connection import get_db_connection
import pandas as pd
import logging

logger = logging.getLogger(__name__)


def save_message(
    message_id: int, chat_id: int, sender_id: int, content: str, timestamp: str
):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()

            # Get all existing message_ids from the database
            cursor.execute("SELECT message_id FROM Telegram_Message")
            existing_message_ids = {row[0] for row in cursor.fetchall()}

            # Check if the message_id already exists
            if message_id in existing_message_ids:
                return {
                    "success": False,
                    "message": f"Message with message_id {message_id} already exists in the database. Skipping insertion.",
                }
            cursor.execute(
                "insert into Telegram_Message (message_id, chat_id, sender_id, content, timestamp) values (?, ?, ?, ?, ?)",
                (message_id, chat_id, sender_id, content, timestamp),
            )
            return {"success": True, "message": "Message saved successfully."}
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()
    conn = get_db_connection()


def replace_cached_telegram_admins(
    chat_id: int, chat_name: str, members: list[dict[str, int | str]]
):
    conn = get_db_connection()
    if conn is None:
        raise RuntimeError("Database is unavailable.")

    try:
        conn.autocommit = False
        cursor = conn.cursor()
        cursor.execute("DELETE FROM Temp_Telegram_Group WHERE chat_id = ?", (chat_id,))
        for member in members:
            cursor.execute(
                "INSERT INTO Temp_Telegram_Group (chat_id, chat_name, user_id, user_name, role) VALUES (?, ?, ?, ?, ?)",
                (
                    chat_id,
                    chat_name,
                    member["user_id"],
                    member["user_name"],
                    member["role"],
                ),
            )
        conn.commit()
    except Exception:
        conn.rollback()
        logger.exception("Error refreshing Telegram administrators for chat_id %s", chat_id)
        raise
    finally:
        conn.close()


def save_attachment(message_id: int, attachment_url: str):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            row = cursor.execute(
                "SELECT id FROM Telegram_Message WHERE message_id = ?", (message_id,)
            ).fetchone()
            if row is None:
                logger.error(
                    f"No message found with message_id {message_id}. Cannot save attachment."
                )
                return {
                    "success": False,
                    "message": f"No message found with message_id {message_id}. Cannot save attachment.",
                }
            id = row[0]
            cursor.execute(
                "insert into Temp_Telegram_Resource (message_id, url) values (?, ?)",
                (id, attachment_url),
            )
            return {"success": True, "message": "Attachment saved successfully."}
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()
