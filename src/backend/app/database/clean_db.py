import os
import pyodbc
from dotenv import load_dotenv

load_dotenv()


def _get_connection():
    """Establishes connection to the target database."""
    server = os.getenv("SERVER", "100.108.72.65,1433")
    database = os.getenv("DATABASE", "UniFlowDB")
    uid = os.getenv("UID", "sa")
    pwd = os.getenv("PWD", "Minhtam01@")

    if not all([server, uid, pwd]):
        raise ValueError("Missing database connection credentials in environment.")

    conn_str = (
        "Driver={ODBC Driver 18 for SQL Server};"
        f"Server={server};"
        f"Database={database};"
        f"UID={uid};"
        f"PWD={pwd};"
        "TrustServerCertificate=yes;"
    )
    return pyodbc.connect(conn_str, autocommit=True)


def clean_database(reseed_identities: bool = True):
    """
    Deletes all records from all 12 UniFlow tables in reverse dependency order,
    preserving table structures and optionally resetting auto-increment IDs to 1.
    """
    db_name = os.getenv("DATABASE", "UniFlowDB")
    print(f"[*] Cleaning all data from '{db_name}'...")

    conn = _get_connection()
    try:
        cursor = conn.cursor()

        # Step 1: Break self-referencing foreign keys on Task
        cursor.execute("UPDATE [Task] SET [parent_task_id] = NULL;")

        # Step 2: Delete data in proper dependency order across all 12 tables
        deletion_order = [
            "AssignmentFeedback",
            "Reminder",
            "Notification_User",
            "Notification",
            "Resource",
            "Task",
            "Purpose",
            "Sprint",
            "Project_Member",
            "Project",
            "Role",
            "User",
        ]

        for table in deletion_order:
            cursor.execute(f"DELETE FROM [{table}];")
            print(f"  [x] Cleared table: {table}")

        # Step 3: Reseed auto-increment IDENTITY columns back to start (tables with IDENTITY)
        if reseed_identities:
            identity_tables = [
                "User",
                "Role",
                "Project",
                "Sprint",
                "Purpose",
                "Task",
                "Resource",
                "Notification",
                "Reminder",
                "AssignmentFeedback",
            ]
            for table in identity_tables:
                try:
                    cursor.execute(f"DBCC CHECKIDENT ('[{table}]', RESEED, 0);")
                except Exception:
                    pass
            print("[+] Auto-increment IDs reseeded to 1.")

        print(f"\n[+] Database '{db_name}' is now completely clean (all tables empty).")

    finally:
        conn.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Clean all data from UniFlowDB tables")
    parser.add_argument(
        "--force", "-f",
        action="store_true",
        help="Skip confirmation prompt and immediately clean tables",
    )
    parser.add_argument(
        "--no-reseed",
        action="store_true",
        help="Do not reset IDENTITY (auto-increment) counters",
    )
    args = parser.parse_args()

    if not args.force:
        db_name = os.getenv("DATABASE", "UniFlowDB")
        confirm = input(f"Are you sure you want to delete ALL data in '{db_name}'? (y/N): ").strip().lower()
        if confirm not in ("y", "yes"):
            print("[-] Cleanup canceled.")
            exit(0)

    clean_database(reseed_identities=not args.no_reseed)