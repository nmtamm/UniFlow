"""Project key persistence, serialized on the same row as Project Settings."""

from .key_crypto import ProtectedKey
from ..projects.repository import ProjectRepository, ProjectSettingsError


class ProjectKeyRepository(ProjectRepository):
    @staticmethod
    def _collection(cursor, project_id: int, unlocked: bool) -> dict:
        cursor.execute(
            "SELECT id, key_hint FROM Project_Api_Key WHERE project_id = ? ORDER BY id",
            project_id,
        )
        keys = [{"id": row[0], "key_hint": row[1]} for row in cursor.fetchall()]
        if any(not key["key_hint"] for key in keys):
            raise ProjectSettingsError(503, "Project AI key migration is incomplete.")
        return {"limits_unlocked": unlocked and bool(keys), "keys": keys}

    def require_manager(self, project_id: int, user_id: int) -> None:
        with self.settings_connection() as conn:
            self._require_project_manager(conn.cursor(), project_id, user_id)

    def list_keys(self, project_id: int, user_id: int) -> dict:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            unlocked, _ = self.lock_ai_policy(cursor, project_id)
            self._require_project_manager(cursor, project_id, user_id)
            return self._collection(cursor, project_id, unlocked)

    def add_key(self, project_id: int, user_id: int, key: ProtectedKey) -> dict:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            unlocked, _ = self.lock_ai_policy(cursor, project_id)
            self._require_project_manager(cursor, project_id, user_id)
            cursor.execute(
                "SELECT key_fingerprint FROM Project_Api_Key WHERE project_id = ?", project_id
            )
            fingerprints = [row[0] for row in cursor.fetchall()]
            if any(value is None for value in fingerprints):
                raise ProjectSettingsError(503, "Project AI key migration is incomplete.")
            if key.fingerprint in fingerprints:
                raise ProjectSettingsError(409, "This project already uses that key.", code="api_key_duplicate")
            if len(fingerprints) >= 10:
                raise ProjectSettingsError(409, "This project already has 10 keys.", code="api_key_limit")
            cursor.execute(
                """INSERT INTO Project_Api_Key(project_id, key_ciphertext, key_fingerprint, key_hint)
                VALUES (?, ?, ?, ?)""",
                project_id, key.ciphertext, key.fingerprint, key.hint,
            )
            unlocked = unlocked or not fingerprints
            cursor.execute(
                "UPDATE Project SET ai_key_revision = ai_key_revision + 1, ai_limits_unlocked = ? WHERE id = ?",
                unlocked, project_id,
            )
            return self._collection(cursor, project_id, unlocked)

    def delete_key(self, project_id: int, user_id: int, key_id: int) -> None:
        with self.settings_connection(transactional=True) as conn:
            cursor = conn.cursor()
            self.lock_ai_policy(cursor, project_id)
            self._require_project_manager(cursor, project_id, user_id)
            cursor.execute(
                "DELETE FROM Project_Api_Key OUTPUT DELETED.id WHERE project_id = ? AND id = ?",
                project_id, key_id,
            )
            if cursor.fetchone() is None:
                raise ProjectSettingsError(404, "Key not found.")
            cursor.execute("UPDATE Project SET ai_key_revision = ai_key_revision + 1 WHERE id = ?", project_id)
            cursor.execute("SELECT TOP (1) id FROM Project_Api_Key WHERE project_id = ?", project_id)
            if cursor.fetchone() is None:
                self.reset_ai_policy(cursor, project_id)
