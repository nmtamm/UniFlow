import pyodbc
from .database_connection import get_db_connection


class DatabaseTestSuite:
    """
    Comprehensive test suite for UniFlowDB:
    - Verifies schema existence for all 10 ERD tables.
    - Tests positive operational flows (User, Project, Sprint, Purpose, Task, Subtasks, Notifications, Reminders).
    - Tests negative constraint enforcement (Foreign Keys, CHECK constraints, NOT NULL, PK uniqueness, deletion blocks).
    - Every test uses transaction rollback so the database remains unchanged.
    """

    def __init__(self):
        self.passed = 0
        self.failed = 0
        self.total = 0

    def assert_test(self, test_name: str, condition: bool, message: str = ""):
        self.total += 1
        if condition:
            self.passed += 1
            print(f"  [PASS] {test_name}")
        else:
            self.failed += 1
            print(f"  [FAIL] {test_name}: {message}")

    def run_all(self):
        print("==========================================================")
        print("     UniFlow Database Test Suite (Passing & Failing Cases)")
        print("==========================================================")

        conn = get_db_connection()
        if not conn:
            print("[-] Cannot connect to database. Aborting test run.")
            return

        try:
            # Group 1: Schema Existence
            print("\n--- 1. Table Existence Verification ---")
            self.test_tables_exist(conn)

            # Group 2: Positive Tests (Must Pass)
            print("\n--- 2. Positive Tests (Database Must Succeed) ---")
            self.test_valid_user_insert(conn)
            self.test_valid_project_and_membership(conn)
            self.test_valid_sprint_and_purpose(conn)
            self.test_valid_task_with_subtask(conn)
            self.test_valid_task_statuses(conn)
            self.test_valid_notification_and_reminder(conn)

            # Group 3: Negative Tests (Database Must Enforce Constraints)
            print("\n--- 3. Negative Tests (Database Must Enforce Constraints) ---")
            self.test_fail_foreign_key_project_manager(conn)
            self.test_fail_foreign_key_task_user(conn)
            self.test_fail_invalid_task_status(conn)
            self.test_fail_invalid_notification_status(conn)
            self.test_fail_invalid_reminder_response(conn)
            self.test_fail_null_constraint_user(conn)
            self.test_fail_duplicate_project_member_key(conn)
            self.test_fail_delete_user_with_referenced_project(conn)

        finally:
            conn.close()

        print("\n==========================================================")
        print(f"  Test Results: {self.passed} Passed, {self.failed} Failed (Total: {self.total})")
        print("==========================================================")
        if self.failed == 0:
            print("[+] All database integrity and constraint checks passed!")

    # -------------------------------------------------------------------------
    # Group 1: Existence
    # -------------------------------------------------------------------------
    def test_tables_exist(self, conn):
        expected_tables = {
            "User",
            "Project",
            "Project_Member",
            "Sprint",
            "Purpose",
            "Task",
            "Resource",
            "Notification",
            "Notification_User",
            "Reminder",
        }
        cursor = conn.cursor()
        cursor.execute("""
            SELECT TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_TYPE = 'BASE TABLE'
        """)
        actual_tables = {row[0] for row in cursor.fetchall()}
        missing = expected_tables - actual_tables
        self.assert_test(
            "All 10 ERD tables exist in database",
            len(missing) == 0,
            f"Missing tables: {missing}",
        )

    # -------------------------------------------------------------------------
    # Group 2: Positive Tests (Using rollback to avoid polluting database)
    # -------------------------------------------------------------------------
    def test_valid_user_insert(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO [User] ([name], [password]) 
                VALUES ('Test User A', 'secure_hash_123');
            """)
            cursor.execute("SELECT @@IDENTITY;")
            user_id = cursor.fetchone()[0]
            self.assert_test(
                "Valid User insertion & Identity generation",
                user_id is not None and user_id > 0,
            )
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_valid_project_and_membership(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Mgr User', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            mgr_id = cursor.fetchone()[0]

            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Member User', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            member_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) 
                VALUES ('Project Alpha', 'srv_123', 'Discord', {mgr_id});
            """)
            cursor.execute("SELECT @@IDENTITY;")
            proj_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id]) 
                VALUES ({proj_id}, {member_id}, 'discord_member_acc');
            """)
            self.assert_test("Valid Project and Project_Member insertion", True)
        except Exception as e:
            self.assert_test("Valid Project and Project_Member insertion", False, str(e))
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_valid_sprint_and_purpose(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('U1', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P1', 's1', 'Telegram', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Sprint] ([name], [project_id]) VALUES ('Sprint 1', {p_id});")
            cursor.execute(f"INSERT INTO [Purpose] ([description], [project_id]) VALUES ('Frontend', {p_id});")
            self.assert_test("Valid Sprint and Purpose foreign key linking", True)
        except Exception as e:
            self.assert_test("Valid Sprint and Purpose foreign key linking", False, str(e))
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_valid_task_with_subtask(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            # Parent task
            cursor.execute(f"""
                INSERT INTO [Task] ([description], [status], [user_id], [project_id])
                VALUES ('Parent Task', 'on-going', {u_id}, {p_id});
            """)
            cursor.execute("SELECT @@IDENTITY;")
            parent_task_id = cursor.fetchone()[0]

            # Subtask linking to parent task
            cursor.execute(f"""
                INSERT INTO [Task] ([description], [status], [parent_task_id], [user_id], [project_id])
                VALUES ('Child Subtask', 'to-do', {parent_task_id}, {u_id}, {p_id});
            """)
            cursor.execute("SELECT @@IDENTITY;")
            subtask_id = cursor.fetchone()[0]

            self.assert_test("Self-referencing Task (parent_task_id -> Task.id)", subtask_id is not None)
        except Exception as e:
            self.assert_test("Self-referencing Task (parent_task_id -> Task.id)", False, str(e))
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_valid_task_statuses(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            for status in ['to-do', 'on-going', 'in-review', 'done']:
                cursor.execute(f"""
                    INSERT INTO [Task] ([description], [status], [user_id], [project_id])
                    VALUES ('Task for {status}', '{status}', {u_id}, {p_id});
                """)
            self.assert_test("All 4 valid Task status values ('to-do', 'on-going', 'in-review', 'done')", True)
        except Exception as e:
            self.assert_test("All 4 valid Task status values", False, str(e))
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_valid_notification_and_reminder(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Task] ([description], [user_id], [project_id]) VALUES ('Task 1', {u_id}, {p_id});")
            cursor.execute("SELECT @@IDENTITY;")
            t_id = cursor.fetchone()[0]

            # Notification and Notification_User
            cursor.execute(f"INSERT INTO [Notification] ([content], [project_id], [task_id]) VALUES ('Notice', {p_id}, {t_id});")
            cursor.execute("SELECT @@IDENTITY;")
            n_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Notification_User] ([notification_id], [user_id], [status]) VALUES ({n_id}, {u_id}, 'unread');")

            # Reminder with valid response ('Yes')
            cursor.execute(f"INSERT INTO [Reminder] ([content], [response], [user_id], [task_id]) VALUES ('Remind', 'Yes', {u_id}, {t_id});")

            self.assert_test("Valid Notification_User and Reminder with allowed enum values", True)
        except Exception as e:
            self.assert_test("Valid Notification_User and Reminder with allowed enum values", False, str(e))
        finally:
            conn.rollback()
            conn.autocommit = True

    # -------------------------------------------------------------------------
    # Group 3: Negative Tests (Expect Errors)
    # -------------------------------------------------------------------------
    def test_fail_foreign_key_project_manager(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) 
                VALUES ('Ghost Project', 'srv_err', 'Discord', 999999);
            """)
            self.assert_test("Reject Project with non-existent manager_id (FK violation)", False, "Should have failed FK constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject Project with non-existent manager_id (FK violation)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_foreign_key_task_user(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Valid User', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Task] ([description], [user_id], [project_id]) 
                VALUES ('Invalid Task', 999999, {p_id});
            """)
            self.assert_test("Reject Task with non-existent user_id (FK violation)", False, "Should have failed FK constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject Task with non-existent user_id (FK violation)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_invalid_task_status(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Task] ([description], [status], [user_id], [project_id]) 
                VALUES ('Bad Status Task', 'in-progress', {u_id}, {p_id});
            """)
            self.assert_test("Reject invalid Task status 'in-progress' (CHECK constraint)", False, "Should have failed CHECK constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject invalid Task status 'in-progress' (CHECK constraint)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_invalid_notification_status(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Notification] ([content], [project_id]) VALUES ('Notice', {p_id});")
            cursor.execute("SELECT @@IDENTITY;")
            n_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Notification_User] ([notification_id], [user_id], [status]) 
                VALUES ({n_id}, {u_id}, 'archived');
            """)
            self.assert_test("Reject invalid Notification_User status 'archived' (CHECK constraint)", False, "Should have failed CHECK constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject invalid Notification_User status 'archived' (CHECK constraint)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_invalid_reminder_response(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Task] ([description], [user_id], [project_id]) VALUES ('Task', {u_id}, {p_id});")
            cursor.execute("SELECT @@IDENTITY;")
            t_id = cursor.fetchone()[0]

            cursor.execute(f"""
                INSERT INTO [Reminder] ([content], [response], [user_id], [task_id]) 
                VALUES ('Check', 'Maybe', {u_id}, {t_id});
            """)
            self.assert_test("Reject invalid Reminder response 'Maybe' (CHECK constraint)", False, "Should have failed CHECK constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject invalid Reminder response 'Maybe' (CHECK constraint)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_null_constraint_user(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES (NULL, 'some_pw');")
            self.assert_test("Reject User with NULL name (NOT NULL constraint)", False, "Should have failed NOT NULL constraint!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject User with NULL name (NOT NULL constraint)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_duplicate_project_member_key(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Dev', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('P', 's', 'Discord', {u_id});")
            cursor.execute("SELECT @@IDENTITY;")
            p_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id]) VALUES ({p_id}, {u_id}, 'acc_1');")
            cursor.execute(f"INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id]) VALUES ({p_id}, {u_id}, 'acc_2');")
            self.assert_test("Reject duplicate primary key in Project_Member (PK violation)", False, "Should have failed PK uniqueness!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Reject duplicate primary key in Project_Member (PK violation)", True)
        finally:
            conn.rollback()
            conn.autocommit = True

    def test_fail_delete_user_with_referenced_project(self, conn):
        conn.autocommit = False
        try:
            cursor = conn.cursor()
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Manager User', 'pw');")
            cursor.execute("SELECT @@IDENTITY;")
            u_id = cursor.fetchone()[0]

            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('Protected Project', 's', 'Discord', {u_id});")
            cursor.execute(f"DELETE FROM [User] WHERE [id] = {u_id};")
            self.assert_test("Block deleting User when referenced as Project manager (FK conflict)", False, "Should have failed FK deletion conflict!")
        except (pyodbc.IntegrityError, pyodbc.ProgrammingError):
            self.assert_test("Block deleting User when referenced as Project manager (FK conflict)", True)
        finally:
            conn.rollback()
            conn.autocommit = True


if __name__ == "__main__":
    suite = DatabaseTestSuite()
    suite.run_all()
