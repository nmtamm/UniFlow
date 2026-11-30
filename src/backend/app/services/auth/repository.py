"""Feature-owned SQL repository operations migrated from the legacy database module."""

import logging
from ...database.database_connection import get_db_connection

logger = logging.getLogger(__name__)

_USER_UPDATE_COLUMNS = {
    "password": "[password]",
    "fullname": "[fullname]",
}


def update_user_record(cursor, user_id: int, updates: dict[str, str]) -> bool:
    """Apply allowlisted User-column updates using an existing cursor."""
    unknown_fields = updates.keys() - _USER_UPDATE_COLUMNS.keys()
    if unknown_fields:
        raise ValueError(f"Unsupported User update fields: {sorted(unknown_fields)}")
    if not updates:
        return False

    fields = list(updates)
    set_clause = ", ".join(f"{_USER_UPDATE_COLUMNS[field]} = ?" for field in fields)
    cursor.execute(
        f"UPDATE [User] SET {set_clause} WHERE [id] = ?",
        *(updates[field] for field in fields),
        user_id,
    )
    return cursor.rowcount != 0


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
