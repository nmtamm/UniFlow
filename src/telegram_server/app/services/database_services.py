from ..database.database_connection import get_db_connection
import pandas as pd
import logging

logger = logging.getLogger(__name__)


def save_message(
    message_id: int, chat_id: int, sender_id: int, content: str, timestamp: str
):
    conn = get_db_connection()
    if conn is None:
        return {"success": False, "message": "Database is unavailable."}

    try:
        cursor = conn.cursor()
        exists = cursor.execute(
            "SELECT 1 FROM Telegram_Message WHERE message_id = ?", (message_id,)
        ).fetchone()

        if exists:
            return {
                "success": False,
                "message": f"Message with message_id {message_id} already exists. Skipping insertion.",
            }

        cursor.execute(
            "INSERT INTO Telegram_Message (message_id, chat_id, sender_id, content, timestamp) VALUES (?, ?, ?, ?, ?)",
            (message_id, chat_id, sender_id, content, timestamp),
        )
        conn.commit()
        return {"success": True, "message": "Message saved successfully."}
    except Exception as e:
        conn.rollback()
        logger.exception("Error saving message %s", message_id)
        return {"success": False, "message": str(e)}
    finally:
        conn.close()


def save_attachment(message_id: int, attachment_url: str):
    conn = get_db_connection()
    if conn is None:
        return {"success": False, "message": "Database is unavailable."}

    try:
        cursor = conn.cursor()
        row = cursor.execute(
            "SELECT id FROM Telegram_Message WHERE message_id = ?", (message_id,)
        ).fetchone()
        if row is None:
            logger.error(
                "No message found with message_id %s. Cannot save attachment.",
                message_id,
            )
            return {
                "success": False,
                "message": f"No message found with message_id {message_id}. Cannot save attachment.",
            }

        cursor.execute(
            "INSERT INTO Temp_Telegram_Resource (message_id, url) VALUES (?, ?)",
            (row[0], attachment_url),
        )
        conn.commit()
        return {"success": True, "message": "Attachment saved successfully."}
    except Exception as e:
        conn.rollback()
        logger.exception("Error saving attachment for message %s", message_id)
        return {"success": False, "message": str(e)}
    finally:
        conn.close()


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
        logger.exception(
            "Error refreshing Telegram administrators for chat_id %s", chat_id
        )
        raise
    finally:
        conn.autocommit = True
        conn.close()
