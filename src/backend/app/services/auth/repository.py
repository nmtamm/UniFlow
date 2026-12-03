"""Database persistence for authentication and user-account operations."""

from contextlib import contextmanager
from typing import Callable, Literal

import pyodbc

from ...database.database_connection import get_db_connection
from ..extraction.repository import ExtractionRepository

_USER_UPDATE_COLUMNS = {
    "password": "[password]",
    "fullname": "[fullname]",
}


class AuthRepositoryUnavailable(Exception):
    """The auth repository could not obtain a database connection."""


class DuplicateUsernameError(Exception):
    """A username insert violated the database's unique constraint."""


AccountDeletionResult = Literal[
    "deleted", "user_not_found", "incorrect_password", "tasks_assigned"
]


class AuthRepository:
    """Owns SQL queries, connection lifecycle, and auth data transactions."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory or get_db_connection

    @contextmanager
    def connection(self):
        conn = self.connection_factory()
        if conn is None:
            raise AuthRepositoryUnavailable("Unable to connect to the database.")
        try:
            yield conn
        finally:
            conn.close()

    @staticmethod
    def update_user_record(cursor, user_id: int, updates: dict[str, str]) -> bool:
        """Apply allowlisted User-column updates using an existing cursor."""
        unknown_fields = updates.keys() - _USER_UPDATE_COLUMNS.keys()
        if unknown_fields:
            raise ValueError(f"Unsupported User update fields: {sorted(unknown_fields)}")
        if not updates:
            return False

        fields = list(updates)
        set_clause = ", ".join(
            f"{_USER_UPDATE_COLUMNS[field]} = ?" for field in fields
        )
        cursor.execute(
            f"UPDATE [User] SET {set_clause} WHERE [id] = ?",
            *(updates[field] for field in fields),
            user_id,
        )
        return cursor.rowcount != 0

    def get_login_user(self, username: str):
        sql = """
            SELECT [id], [user_name], [password], [fullname]
            FROM [User]
            WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?
        """
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(sql, username)
            return cursor.fetchone()

    def create_user(self, username: str, password_hash: str, full_name: str) -> int:
        sql = """
            INSERT INTO [User] ([user_name], [password], [fullname])
            OUTPUT inserted.id
            VALUES (?, ?, ?);
        """
        try:
            with self.connection() as conn:
                cursor = conn.cursor()
                cursor.execute(sql, username, password_hash, full_name)
                row = cursor.fetchone()
                user_id = row[0] if row else 0
                conn.commit()
                return user_id
        except pyodbc.IntegrityError as exc:
            raise DuplicateUsernameError from exc

    def get_profile_user(self, user_id: int):
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [user_name] FROM [User] WHERE [id] = ?",
                user_id,
            )
            return cursor.fetchone()

    def get_username_user(self, username: str):
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT [id], [password], [user_name]
                FROM [User]
                WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?
                """,
                username,
            )
            return cursor.fetchone()

    def username_exists(self, username: str) -> bool:
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id] FROM [User] WHERE [user_name] = ?",
                username,
            )
            return cursor.fetchone() is not None

    def get_user_password(self, user_id: int):
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [password] FROM [User] WHERE [id] = ?",
                user_id,
            )
            return cursor.fetchone()

    def find_username_exact(self, username: str):
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT [id], [user_name]
                FROM [User]
                WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?
                """,
                username,
            )
            return cursor.fetchone()

    def update_user(self, user_id: int, updates: dict[str, str]) -> bool:
        with self.connection() as conn:
            cursor = conn.cursor()
            updated = self.update_user_record(cursor, user_id, updates)
            conn.commit()
            return updated

    def query_username(self, query: str) -> list[str]:
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [user_name] FROM [User] WHERE [user_name] LIKE ?",
                (f"%{query}%",),
            )
            return [row[0] for row in cursor.fetchall()]

    def delete_account(
        self, user_id: int, password_matches: Callable[[str], bool]
    ) -> AccountDeletionResult:
        """Delete an account atomically, delegating password policy to the service."""
        with self.connection() as conn:
            conn.autocommit = False
            cursor = conn.cursor()
            try:
                cursor.execute(
                    "SELECT [id], [password] FROM [User] WHERE [id] = ?",
                    user_id,
                )
                user = cursor.fetchone()
                if not user:
                    conn.rollback()
                    return "user_not_found"
                if not password_matches(user[1]):
                    conn.rollback()
                    return "incorrect_password"

                cursor.execute(
                    "SELECT COUNT(*) FROM [Task] WHERE [user_id] = ?",
                    user_id,
                )
                if cursor.fetchone()[0] > 0:
                    conn.rollback()
                    return "tasks_assigned"

                cursor.execute(
                    "DELETE FROM [Notification_User] WHERE [user_id] = ?",
                    user_id,
                )
                cursor.execute(
                    "DELETE FROM [Project_Member] WHERE [user_id] = ?",
                    user_id,
                )
                cursor.execute(
                    "DELETE FROM [Temp_Discord_Server] WHERE [user_id] = ?",
                    user_id,
                )
                ExtractionRepository().update_temp_extracted_task_record(
                    cursor, {"user_id": None}, user_id=user_id
                )
                cursor.execute("DELETE FROM [User] WHERE [id] = ?", user_id)
                conn.commit()
                return "deleted"
            except Exception:
                conn.rollback()
                raise
