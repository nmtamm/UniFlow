import unittest
from datetime import datetime
from unittest.mock import Mock

from app.services.messaging.repository import MessagingRepository
from app.services.database_services import DatabaseServices


class MessagingRepositoryTests(unittest.TestCase):
    def test_delete_temp_discord_servers_commits_when_rows_are_deleted(self):
        connection = Mock()
        connection.cursor.return_value.rowcount = 1
        database_services = DatabaseServices(connection_factory=lambda: connection)
        backend = database_services.messaging

        self.assertTrue(backend.delete_temp_discord_servers(user_id=8))

        connection.commit.assert_called_once_with()
        connection.close.assert_called_once_with()

    def test_get_telegram_chat_variants(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        repo = MessagingRepository(connection_factory=lambda: conn)

        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_telegram_chat("tok"))

        cursor.fetchone.return_value = (12345,)
        cursor.fetchall.return_value = []
        self.assertIsNone(repo.get_telegram_chat("tok"))

        cursor.fetchall.return_value = [
            ("Team Chat", 1, "Alice", "creator"),
            ("Team Chat", 1, "Alice", "creator"),
            ("Team Chat", 2, "Bob", "member"),
        ]
        result = repo.get_telegram_chat("tok")
        self.assertEqual(result["chat_id"], 12345)
        self.assertEqual(result["chat_name"], "Team Chat")
        self.assertEqual(len(result["members"]), 2)

        cursor.execute.side_effect = RuntimeError("db err")
        self.assertIsNone(repo.get_telegram_chat("tok"))

    def test_temp_discord_servers_add_get_delete(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        repo = MessagingRepository(connection_factory=lambda: conn)

        repo.add_temp_discord_servers([{"id": "g1", "name": "Guild 1"}], 7)
        conn.commit.assert_called_once()
        # The list of an earlier sign-in goes first, otherwise every server shows up twice.
        statements = [call.args for call in cursor.execute.call_args_list]
        self.assertEqual(
            [(sql.split()[0], params) for sql, params in statements],
            [("DELETE", (7,)), ("INSERT", (7, "g1", "Guild 1"))],
        )

        cursor.fetchall.return_value = [("g1", "Guild 1")]
        self.assertEqual(repo.get_temp_discord_servers(7), [{"id": "g1", "name": "Guild 1"}])

        cursor.rowcount = 0
        self.assertFalse(repo.delete_temp_discord_servers(7))

        cursor.execute.side_effect = RuntimeError("boom")
        repo.add_temp_discord_servers([{"id": "g1", "name": "Guild 1"}], 7)
        conn.rollback.assert_called()
        self.assertIsNone(repo.get_temp_discord_servers(7))
        self.assertFalse(repo.delete_temp_discord_servers(7))

    def test_telegram_messages_ai_messages_and_attachments(self):
        repo_no_conn = MessagingRepository(connection_factory=lambda: None)
        with self.assertRaises(RuntimeError):
            repo_no_conn.get_telegram_ai_messages(1, None, None, 10)

        conn = Mock()
        cursor = conn.cursor.return_value
        repo = MessagingRepository(connection_factory=lambda: conn)

        ts = datetime(2026, 12, 1, 10, 0)
        cursor.fetchall.return_value = [(1, 42, "hello", ts)]
        msgs = repo.get_telegram_message(100)
        self.assertEqual(msgs[0]["sender_id"], "42")

        ai_by_id = repo.get_telegram_ai_messages(100, None, 5, 10)
        self.assertEqual(len(ai_by_id), 1)
        ai_by_ts = repo.get_telegram_ai_messages(100, ts, None, 10)
        self.assertEqual(len(ai_by_ts), 1)

        cursor.fetchall.return_value = [("https://cdn/file.png",)]
        self.assertEqual(repo.get_telegram_attachment(1), ["https://cdn/file.png"])

        cursor.execute.side_effect = RuntimeError("err")
        self.assertIsNone(repo.get_telegram_message(100))
        self.assertIsNone(repo.get_telegram_attachment(1))

    def test_delete_temp_telegram_groups_and_latest_extraction_time(self):
        conn = Mock()
        cursor = conn.cursor.return_value
        repo = MessagingRepository(connection_factory=lambda: conn)

        cursor.rowcount = 1
        self.assertTrue(repo.delete_temp_telegram_groups("-100123"))
        conn.commit.assert_called_once()

        cursor.rowcount = 0
        self.assertFalse(repo.delete_temp_telegram_groups("-100123"))

        cursor.fetchone.return_value = None
        self.assertIsNone(repo.get_latest_extraction_time("srv1"))

        cursor.fetchone.return_value = (datetime(2026, 12, 1, 10, 0),)
        self.assertIsNotNone(repo.get_latest_extraction_time("srv1"))

        cursor.execute.side_effect = RuntimeError("err")
        self.assertFalse(repo.delete_temp_telegram_groups("-100123"))
        conn.rollback.assert_called_once()
        self.assertIsNone(repo.get_latest_extraction_time("srv1"))


if __name__ == "__main__":
    unittest.main()
