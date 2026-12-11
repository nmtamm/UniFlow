"""Database persistence for authentication and user-account operations."""

from contextlib import contextmanager
from typing import Callable, Literal

import pyodbc

from ...database.database_connection import get_db_connection

_USER_UPDATE_COLUMNS = {
    "password": "[password]",
    "fullname": "[fullname]",
}


class AuthRepositoryUnavailable(Exception):
    """The auth repository could not obtain a database connection."""


class DuplicateUsernameError(Exception):
    """A username insert violated the database's unique constraint."""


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
            raise ValueError(
                f"Unsupported User update fields: {sorted(unknown_fields)}"
            )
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
        # Match case-sensitive identity lookups. The database UNIQUE constraint is
        # still required for concurrent inserts; see auth-database-handoff.md.
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id] FROM [User] WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?",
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
        # LIKE inherits the column collation, so the CS migration also makes this
        # autocomplete case-sensitive. Keep identity selection exact downstream.
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [user_name] FROM [User] WHERE [user_name] LIKE ?",
                (f"%{query}%",),
            )
            return [row[0] for row in cursor.fetchall()]

    def get_user_by_username(self, username: str):
        # Preserve exact casing when resolving an account; Alice and alice differ.
        with self.connection() as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT [id], [user_name], [fullname] FROM [User] WHERE [user_name] COLLATE SQL_Latin1_General_CP1_CS_AS = ?",
                username,
            )
            return cursor.fetchone()

    def get_user_id_by_messaging_account(self, social_account_id: int, server_id: str):
        with self.connection() as conn:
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
                return None
            return row[0]

    def delete_account(self, user_id: int) -> bool:
        """Delete an account atomically, delegating password policy to the service."""
        with self.connection() as conn:
            cursor = conn.cursor()
            try:
                cursor.execute(
                    "DELETE FROM [User] WHERE [id] = ?",
                    user_id,
                )

                if cursor.rowcount == 0:
                    conn.rollback()
                    return False
                return True
            except Exception:
                conn.rollback()
                raise
