"""Invitation lifecycle on a real (in-memory) database: a pending Project_Member row."""

import re
import sqlite3
import unittest

from app.error.project import ProjectSettingsError
from app.services.projects.repository import INVITATION_STATUS_SQL, ProjectRepository

SCHEMA = """
    CREATE TABLE Role (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE User (id INTEGER PRIMARY KEY, user_name TEXT, fullname TEXT);
    CREATE TABLE Project (id INTEGER PRIMARY KEY, name TEXT, platform TEXT);
    CREATE TABLE Project_Member (
        project_id INTEGER, user_id INTEGER, messaging_account_id TEXT, role_id INTEGER,
        is_read_remind INTEGER DEFAULT 1, pending_accept INTEGER NOT NULL DEFAULT 1,
        private_channel_id TEXT, PRIMARY KEY (project_id, user_id)
    );
    CREATE TABLE Notification (
        id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, event TEXT, content TEXT
    );
    CREATE TABLE Notification_User (
        notification_id INTEGER REFERENCES Notification(id) ON DELETE CASCADE,
        user_id INTEGER, status TEXT DEFAULT 'unread', PRIMARY KEY (notification_id, user_id)
    );
    INSERT INTO Role VALUES (1, 'Manager'), (2, 'Member');
    INSERT INTO User VALUES (5, 'manager', NULL), (8, 'khang', NULL), (9, 'linh', NULL);
    INSERT INTO Project VALUES (1, 'Alpha', 'Discord');
    INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id, pending_accept)
        VALUES (1, 5, '1005', 1, 0);
"""


class SqliteCursor:
    """Runs the repository's T-SQL on SQLite by dropping what SQLite lacks."""

    def __init__(self, db):
        self.cursor = db.cursor()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def execute(self, query, *params):
        if len(params) == 1 and isinstance(params[0], tuple):
            params = params[0]
        query = re.sub(r"WITH \(UPDLOCK, HOLDLOCK\)|COLLATE \w+|TOP 1|SET NOCOUNT ON;", "", query)
        insert, identity, _ = query.partition("SELECT CAST(SCOPE_IDENTITY() AS INT);")
        self.cursor.execute(insert, params)
        if identity:
            self.cursor.execute("SELECT last_insert_rowid()")
        return self

    def __getattr__(self, name):
        return getattr(self.cursor, name)


class SqliteConnection:
    def __init__(self, db):
        self.db = db

    def cursor(self):
        return SqliteCursor(self.db)

    def commit(self):
        self.db.commit()

    def rollback(self):
        self.db.rollback()

    def close(self):
        pass


class ProjectInvitationLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.create_function("CONCAT", -1, lambda *parts: "".join(map(str, parts)))
        self.db.executescript(SCHEMA)
        self.repository = ProjectRepository(lambda: SqliteConnection(self.db))

    def invite(self, username="khang", account="1008"):
        self.repository.add_managed_project_members(
            1, 5, [{"username": username, "messaging_account_id": account}]
        )

    def respond(self, user_id, decision):
        return self.repository.respond_to_invitation(user_id, 1, decision)

    def statuses(self):
        """What the notification list reports for user 8, oldest first."""
        rows = self.db.execute(
            f"""
            SELECT {INVITATION_STATUS_SQL} FROM Notification n
            JOIN Notification_User nu ON nu.notification_id = n.id
            LEFT JOIN Project_Member pm
                ON pm.project_id = n.project_id AND pm.user_id = nu.user_id
            WHERE nu.user_id = 8 ORDER BY n.id
            """
        )
        return [row[0] for row in rows]

    def members(self):
        return self.db.execute(
            "SELECT user_id, pending_accept FROM Project_Member ORDER BY user_id"
        ).fetchall()

    def assert_refused(self, status, code, call, *args):
        with self.assertRaises(ProjectSettingsError) as raised:
            call(*args)
        self.assertEqual((raised.exception.status_code, raised.exception.code), (status, code))

    def test_a_pending_invitation_gives_no_access(self):
        self.invite()

        self.assertEqual(self.repository.get_projects(8), [])
        self.assertIsNone(self.repository.get_role(8, 1))
        self.assertEqual([m["user_id"] for m in self.repository.get_project_members(1)], [5])
        self.assertEqual(
            [m["user_id"] for m in self.repository.list_pending_invitations(1, 5)], [8]
        )
        self.assert_refused(
            404, None, self.repository.remove_managed_project_member, 1, 5, 8
        )

    def test_only_the_manager_can_list_pending_invitations(self):
        self.invite()
        for user_id in (8, 9):
            self.assert_refused(403, None, self.repository.list_pending_invitations, 1, user_id)

    def test_accepting_activates_the_membership_and_reads_the_notification(self):
        self.invite()

        self.assert_refused(404, None, self.respond, 9, "accept")
        self.assertEqual(self.respond(8, "accept"), "accepted")
        self.assertEqual(self.respond(8, "accept"), "accepted")

        self.assertEqual([p["id"] for p in self.repository.get_projects(8)], [1])
        self.assertEqual(self.repository.get_role(8, 1), "Member")
        self.assertEqual(self.repository.list_pending_invitations(1, 5), [])
        self.assertEqual(
            self.db.execute("SELECT status FROM Notification_User").fetchall(), [("read",)]
        )

    def test_declining_never_removes_an_active_member(self):
        self.invite()
        self.respond(8, "accept")

        self.assert_refused(409, None, self.respond, 8, "decline")
        # The manager was never invited, so there is nothing to answer.
        self.assert_refused(404, None, self.respond, 5, "decline")
        self.assertEqual(self.members(), [(5, 0), (8, 0)])

    def test_declining_releases_both_accounts_for_another_invitation(self):
        self.invite()
        self.assertEqual(self.respond(8, "decline"), "declined")
        self.assertEqual(self.respond(8, "decline"), "declined")
        self.assert_refused(409, None, self.respond, 8, "accept")
        self.assertEqual(self.members(), [(5, 0)])

        self.invite()
        self.assertEqual(self.statuses(), ["declined", "pending"])
        self.assertEqual(self.respond(8, "accept"), "accepted")
        self.assertEqual(self.statuses(), ["declined", "accepted"])

    def test_inviting_twice_says_whether_the_person_is_invited_or_a_member(self):
        self.invite()
        self.assert_refused(409, "already_invited", self.invite)
        self.assert_refused(409, "already_invited", self.invite, "linh", "1008")

        self.respond(8, "accept")
        self.assert_refused(409, "already_member", self.invite)
        self.assert_refused(409, "already_member", self.invite, "linh", "1008")

    def test_removing_a_member_deletes_only_their_invitation(self):
        self.invite()
        self.invite("linh", "1009")
        self.respond(8, "accept")

        self.repository.remove_managed_project_member(1, 5, 8)

        self.assertEqual(
            self.db.execute("SELECT user_id FROM Notification_User").fetchall(), [(9,)]
        )
        self.assertEqual(self.repository.get_projects(8), [])
        self.assertEqual(self.respond(9, "accept"), "accepted")


if __name__ == "__main__":
    unittest.main()
