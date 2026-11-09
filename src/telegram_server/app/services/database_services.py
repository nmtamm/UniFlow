from ..database.database_connection import get_db_connection
import pandas as pd
import logging

logger = logging.getLogger(__name__)

def save_message(chat_id: int, sender_id:int, content:str, timestamp:str):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("insert into Telegram_Message (chat_id, sender_id, content, timestamp) values (?, ?, ?, ?)", (chat_id, sender_id, content, timestamp))
            return {"success": True,
                    "message": "Message saved successfully."
                    }
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()
    conn = get_db_connection()

def save_project_member(chat_id: int, chat_name, user_id:int, user_name: str, role:str):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("insert into Temp_Telegram_Group (chat_id, chat_name, user_id, user_name, role) values (?, ?, ?, ?, ?)", (chat_id, chat_name, user_id, user_name, role))
            return {"success": True,
                    "message": "Project member saved successfully."
                    }
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()
    conn = get_db_connection()