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


def init_database():
    """
    Initializes the SQL Server database schema:
    1. Connects to 'master' and creates the target database if it does not exist.
    2. Reads and executes schema.sql to generate all 10 ERD tables and relationships.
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

        # Step 3: Verify created tables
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


if __name__ == "__main__":
    init_database()
