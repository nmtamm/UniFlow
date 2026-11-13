import os
from pathlib import Path
import pyodbc
from dotenv import load_dotenv

load_dotenv()


def _get_connection():
    """Establishes connection to the target database."""
    server = os.getenv("SERVER", "100.108.72.65,1433")
    database = os.getenv("DATABASE", "UniFlowDB")
    uid = os.getenv("UID", "sa")
    pwd = os.getenv("PWD", "Minhtam01@")

    conn_str = (
        "Driver={ODBC Driver 18 for SQL Server};"
        f"Server={server};"
        f"Database={database};"
        f"UID={uid};"
        f"PWD={pwd};"
        "TrustServerCertificate=yes;"
    )
    return pyodbc.connect(conn_str, autocommit=True)


def seed_database(clean_first: bool = False):
    """
    Seeds a realistic mock dataset across all 12 UniFlow tables matching the latest schema.
    If clean_first=True, clears existing records first (in reverse dependency order).
    """
    db_name = os.getenv("DATABASE", "UniFlowDB")
    print(f"[*] Seeding data into '{db_name}'...")

    conn = _get_connection()
    try:
        cursor = conn.cursor()

        if clean_first:
            print("[*] Cleaning existing records...")
            cursor.execute("""
                DELETE FROM [AssignmentFeedback];
                DELETE FROM [Reminder];
                DELETE FROM [Notification_User];
                DELETE FROM [Notification];
                DELETE FROM [Resource];
                DELETE FROM [Task];
                DELETE FROM [Purpose];
                DELETE FROM [Sprint];
                DELETE FROM [Project_Member];
                DELETE FROM [Project];
                DELETE FROM [Role];
                DELETE FROM [User];
            """)
            print("[+] Tables cleared.")

        # Check if users already exist to avoid duplicate seeding
        cursor.execute("SELECT COUNT(*) FROM [User]")
        if cursor.fetchone()[0] > 0 and not clean_first:
            print("[!] Database already contains user data. Use --clean to reset and reseed.")
            return

        print("[*] Inserting expanded dataset matching the updated schema...")

        # ----------------------------------------------------
        # 1. Users (5 Users: user_name, password, fullname)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [User] ([user_name], [password], [fullname]) VALUES
        #     ('alice_nguyen', '$2b$12$e8Yx9pZ...hashed_alice', 'Alice Nguyen'),
        #     ('bob_tran',     '$2b$12$k2L10wA...hashed_bob',   'Bob Tran'),
        #     ('charlie_le',   '$2b$12$m7P31qR...hashed_charlie','Charlie Le'),
        #     ('diana_pham',   '$2b$12$q9S42vT...hashed_diana',  'Diana Pham'),
        #     ('evan_vu',      '$2b$12$v1X53yW...hashed_evan',   'Evan Vu');
        # """)

        # ----------------------------------------------------
        # 2. Roles (manager = ID 1, member = ID 2)
        # ----------------------------------------------------
        cursor.execute("""
            INSERT INTO [Role] ([name]) VALUES
            ('manager'),
            ('member');
        """)

        # ----------------------------------------------------
        # 3. Projects (2 Projects: Web Platform & Mobile App)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Project] ([name], [server_id], [platform], [latest_summarization_time], [latest_summary]) VALUES
        #     ('UniFlow Web Platform', 'discord_guild_987654321', 'Discord', DATEADD(hour, -2, GETDATE()), 'Completed sprint planning and database schema baseline.'),
        #     ('UniFlow Mobile Sync',  'telegram_chat_12345678', 'Telegram', DATEADD(day, -1, GETDATE()),  'Investigating push notification latency on Android.');
        # """)

        # ----------------------------------------------------
        # 4. Project Members (Mapping user, project, messaging account, role_id)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id]) VALUES
        #     (1, 1, 'discord_alice_mgr', 1),
        #     (1, 2, 'discord_bob_dev', 2),
        #     (1, 3, 'discord_charlie_qa', 2),
        #     (2, 4, 'telegram_diana_lead', 1),
        #     (2, 5, 'telegram_evan_dev', 2),
        #     (2, 2, 'telegram_bob_cross', 2);
        # """)

        # ----------------------------------------------------
        # 5. Sprints (Past, Active, Future)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id]) VALUES
        #     ('Sprint 0 - Setup',      'Infrastructure and repository initialization', DATEADD(day, -20, GETDATE()), DATEADD(day, -6, GETDATE()), 1),
        #     ('Sprint 1 - Core Flow',  'Database schema and authentication endpoints', DATEADD(day, -5, GETDATE()),  DATEADD(day, 9, GETDATE()),  1),
        #     ('Sprint 2 - AI Pipeline','Integration with Gemini message extraction',   DATEADD(day, 10, GETDATE()),  DATEADD(day, 24, GETDATE()), 1),
        #     ('Mobile M1 - Proto',     'Initial Flutter prototype and push gateway',   DATEADD(day, -7, GETDATE()),  DATEADD(day, 7, GETDATE()),  2);
        # """)

        # ----------------------------------------------------
        # 6. Purposes
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Purpose] ([description], [project_id]) VALUES
        #     ('Backend Development', 1),
        #     ('Frontend Implementation', 1),
        #     ('UI/UX Design', 1),
        #     ('Quality Assurance', 1),
        #     ('DevOps & Infrastructure', 1),
        #     ('Mobile Architecture', 2),
        #     ('Integration Testing', 2);
        # """)

        # ----------------------------------------------------
        # 7. Tasks (Using valid statuses: pending-accept, to-do, on-going, in-review, done)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Task] ([description], [assigned_time], [due_date], [complete_time], [status], [personal], [parent_task_id], [user_id], [project_id], [sprint_id], [purpose_id]) VALUES
        #     -- Main parent task 1 (Done)
        #     ('Define system architecture diagram and tech stack', DATEADD(day, -18, GETDATE()), DATEADD(day, -10, GETDATE()), DATEADD(day, -11, GETDATE()), 'done', 0, NULL, 1, 1, 1, 5),
            
        #     -- Main parent task 2 (In-review)
        #     ('Set up MS SQL Server and initialize UniFlowDB schema', DATEADD(day, -4, GETDATE()), DATEADD(day, 2, GETDATE()), NULL, 'in-review', 0, NULL, 2, 1, 2, 1),
            
        #     -- Subtask under task 2 (Done)
        #     ('Write and verify schema.sql DDL scripts', DATEADD(day, -4, GETDATE()), DATEADD(day, -1, GETDATE()), DATEADD(day, -1, GETDATE()), 'done', 0, 2, 2, 1, 2, 1),
            
        #     -- Main task 4 (On-going)
        #     ('Build React TaskBoard kanban view component', DATEADD(day, -3, GETDATE()), DATEADD(day, 4, GETDATE()), NULL, 'on-going', 0, NULL, 2, 1, 2, 2),
            
        #     -- Main task 5 (To-do)
        #     ('Create automated integration tests for authentication', DATEADD(day, -2, GETDATE()), DATEADD(day, 6, GETDATE()), NULL, 'to-do', 0, NULL, 3, 1, 2, 4),
            
        #     -- Personal developer task (On-going)
        #     ('Refactor local Docker Compose environment config', DATEADD(day, -1, GETDATE()), DATEADD(day, 1, GETDATE()), NULL, 'on-going', 1, NULL, 2, 1, 2, 5),
            
        #     -- Mobile project task (Pending-accept)
        #     ('Configure Telegram webhook receiver service', DATEADD(day, -1, GETDATE()), DATEADD(day, 5, GETDATE()), NULL, 'pending-accept', 0, NULL, 5, 2, 4, 6);
        # """)

        # ----------------------------------------------------
        # 8. Resources (Attached to Tasks)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Resource] ([link], [task_id]) VALUES
        #     ('https://learn.microsoft.com/en-us/sql/t-sql/statements/create-table-transact-sql', 2),
        #     ('https://fastapi.tiangolo.com/tutorial/cors/', 2),
        #     ('https://react.dev/learn/reusing-logic-with-custom-hooks', 4),
        #     ('https://core.telegram.org/bots/api#getting-updates', 7);
        # """)

        # ----------------------------------------------------
        # 9. Notifications
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Notification] ([content], [date], [project_id], [task_id]) VALUES
        #     ('Sprint 1 - Core Flow has officially started!', DATEADD(day, -5, GETDATE()), 1, NULL),
        #     ('Task "Set up MS SQL Server" moved to In-Review.', DATEADD(hour, -3, GETDATE()), 1, 2),
        #     ('Task "Telegram webhook receiver" assigned to Evan Vu.', DATEADD(day, -1, GETDATE()), 2, 7);
        # """)

        # ----------------------------------------------------
        # 10. Notification_User (Read / Unread states)
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Notification_User] ([notification_id], [user_id], [status]) VALUES
        #     (1, 1, 'read'),
        #     (1, 2, 'read'),
        #     (1, 3, 'unread'),
        #     (2, 1, 'unread'),
        #     (3, 5, 'read');
        # """)

        # ----------------------------------------------------
        # 11. Reminders
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [Reminder] ([content], [date], [reason], [response], [user_id], [task_id]) VALUES
        #     ('Please review database schema DDL script', DATEADD(hour, -2, GETDATE()), 'Review pending for 24h', 'Yes', 1, 2),
        #     ('Daily check-in: Kanban view component progress', DATEADD(hour, 4, GETDATE()), 'Sprint milestone tracker', NULL, 2, 4),
        #     ('Check Telegram bot API token expiration', DATEADD(day, 2, GETDATE()), 'Security rotation policy', 'No', 4, 7);
        # """)

        # ----------------------------------------------------
        # 12. AssignmentFeedback
        # ----------------------------------------------------
        # cursor.execute("""
        #     INSERT INTO [AssignmentFeedback] ([task_id], [member_feedback], [manager_response]) VALUES
        #     (2, 'Initial schema tables created and verified locally.', 'Looks good, please ensure foreign key indices are optimized.'),
        #     (3, 'DDL script executed successfully without errors.', 'Approved.');
        # """)

        print("[+] Expanded dataset seeded successfully!")

        # Summary of row counts
        tables = [
            'User', 'Role', 'Project', 'Project_Member', 'Sprint', 
            'Purpose', 'Task', 'Resource', 'Notification', 
            'Notification_User', 'Reminder', 'AssignmentFeedback'
        ]
        print("\n=== Seeded Records Summary ===")
        for t in tables:
            cursor.execute(f"SELECT COUNT(*) FROM [{t}]")
            print(f"  - {t}: {cursor.fetchone()[0]} rows")

    finally:
        conn.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Seed initial data into UniFlowDB")
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Clear existing records before seeding",
    )
    args = parser.parse_args()

    seed_database(clean_first=args.clean)