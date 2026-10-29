import os
import re
from pathlib import Path
import pyodbc
from dotenv import load_dotenv

load_dotenv()


def _get_connection(db_name: str):
    """Creates a direct pyodbc connection for database administration."""
    server = os.getenv("SERVER")
    uid = os.getenv("UID")
    pwd = os.getenv("PWD")

    if not all([server, uid, pwd]):
        raise ValueError("Missing database connection credentials in environment.")

    conn_str = (
        "Driver={ODBC Driver 18 for SQL Server};"
        f"Server={server};"
        f"Database={db_name};"
        f"UID={uid};"
        f"PWD={pwd};"
        "TrustServerCertificate=yes;"
    )
    return pyodbc.connect(conn_str, autocommit=True)


def init_database(seed_sample_data: bool = False):
    """
    Initializes the SQL Server database schema:
    1. Connects to 'master' and creates the target database if it does not exist.
    2. Reads and executes schema.sql to generate tables and relationships.
    3. Optionally seeds initial test data for development.
    """
    db_name = os.getenv("DATABASE", "UniFlowDB")
    print(f"[*] Initializing database '{db_name}'...")

    # Step 1: Connect to master and ensure target database exists
    try:
        master_conn = _get_connection("master")
    except Exception as e:
        raise ConnectionError(f"Failed to connect to master database: {e}")

    try:
        cursor = master_conn.cursor()
        cursor.execute(f"""
            IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name = N'{db_name}')
            BEGIN
                CREATE DATABASE [{db_name}];
                PRINT 'Database [{db_name}] created.';
            END
            ELSE
            BEGIN
                PRINT 'Database [{db_name}] already exists.';
            END
        """)
        print(f"[+] Target database '{db_name}' is ready.")
    finally:
        master_conn.close()

    # Step 2: Connect to target database and execute schema.sql
    try:
        db_conn = _get_connection(db_name)
    except Exception as e:
        raise ConnectionError(f"Failed to connect to '{db_name}': {e}")

    try:
        cursor = db_conn.cursor()
        schema_path = Path(__file__).parent / "schema.sql"
        if not schema_path.exists():
            raise FileNotFoundError(f"schema.sql not found at {schema_path}")

        schema_sql = schema_path.read_text(encoding="utf-8")

        # Split on GO statements if present, or execute block by block
        statements = re.split(r"^\s*GO\s*$", schema_sql, flags=re.MULTILINE | re.IGNORECASE)
        for stmt in statements:
            stmt = stmt.strip()
            if stmt:
                cursor.execute(stmt)

        print("[+] Schema applied successfully.")

        # Step 3: Seed sample data if requested
        if seed_sample_data:
            seed_initial_data(cursor)

        # Step 4: Verify tables
        cursor.execute("""
            SELECT TABLE_NAME
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_TYPE = 'BASE TABLE'
            ORDER BY TABLE_NAME
        """)
        tables = [row[0] for row in cursor.fetchall()]
        print(f"[+] Verified {len(tables)} tables in '{db_name}': {', '.join(tables)}")

    finally:
        db_conn.close()


def seed_initial_data(cursor):
    """Seeds baseline development records if tables are empty."""
    cursor.execute("SELECT COUNT(*) FROM [User]")
    if cursor.fetchone()[0] == 0:
        print("[*] Seeding sample development data...")

        # 1. Users
        cursor.execute("""
            INSERT INTO [User] ([name], [password]) VALUES
            ('Alice Admin', 'hashed_pw_alice'),
            ('Bob Member', 'hashed_pw_bob'),
            ('Charlie Member', 'hashed_pw_charlie');
        """)

        # 2. Project
        cursor.execute("""
            INSERT INTO [Project] ([name], [server_id], [platform], [latest_summarization_time], [latest_summary], [manager_id]) VALUES
            ('CS300 Course Project', 'discord_guild_12345', 'Discord', GETDATE(), 'Initial kickoff sprint', 1);
        """)

        # 3. Project Members
        cursor.execute("""
            INSERT INTO [project_member] ([project_id], [user_id], [messaging_account_id]) VALUES
            (1, 1, 'discord_user_alice'),
            (1, 2, 'discord_user_bob'),
            (1, 3, 'telegram_user_charlie');
        """)

        # 4. Sprints
        cursor.execute("""
            INSERT INTO [Sprint] ([name], [description], [start_date], [end_date], [project_id]) VALUES
            ('Sprint 1 - Foundation', 'Setup database and core API endpoints', GETDATE(), DATEADD(day, 14, GETDATE()), 1);
        """)

        # 5. Purposes
        cursor.execute("""
            INSERT INTO [Purpose] ([description], [project_id]) VALUES
            ('Backend Development', 1),
            ('Frontend Implementation', 1),
            ('System Architecture & Docs', 1);
        """)

        # 6. Tasks
        cursor.execute("""
            INSERT INTO [Task] ([description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id], [sprint_id], [purpose_id]) VALUES
            ('Setup local MS SQL Server and schema', GETDATE(), DATEADD(day, 3, GETDATE()), 'in-review', 0, 1, 1, 1, 1),
            ('Build React task dashboard components', GETDATE(), DATEADD(day, 5, GETDATE()), 'to-do', 0, 2, 1, 1, 2);
        """)

        # 7. Resources
        cursor.execute("""
            INSERT INTO [Resource] ([link], [task_id]) VALUES
            ('https://learn.microsoft.com/en-us/sql/linux/sql-server-linux-setup', 1);
        """)

        # 8. Notifications & Notification_User
        cursor.execute("""
            INSERT INTO [Notification] ([content], [date], [project_id], [task_id]) VALUES
            ('Sprint 1 has started!', GETDATE(), 1, 1);
        """)
        cursor.execute("""
            INSERT INTO [Notification_User] ([notification_id], [user_id], [status]) VALUES
            (1, 2, 'unread'),
            (1, 3, 'unread');
        """)

        # 9. Reminder
        cursor.execute("""
            INSERT INTO [Reminder] ([content], [date], [reason], [response], [user_id], [task_id]) VALUES
            ('Check task progress for Sprint 1', GETDATE(), 'Approaching deadline', 'Yes', 2, 2);
        """)

        print("[+] Sample data seeded successfully.")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Initialize UniFlow database schema")
    parser.add_argument(
        "--seed",
        action="store_true",
        default=os.getenv("SEED_DATA", "false").lower() in ("1", "true", "yes"),
        help="Seed sample development data (default: False)",
    )
    parser.add_argument(
        "--no-seed",
        action="store_false",
        dest="seed",
        help="Do not seed sample data (schema only)",
    )
    args = parser.parse_args()

    init_database(seed_sample_data=args.seed)
