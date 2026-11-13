import os
import re
from pathlib import Path
import pyodbc
from dotenv import load_dotenv

load_dotenv()


def _get_connection(db_name: str):
    """Creates a direct pyodbc connection for database administration."""
    server = os.getenv("SERVER", "100.108.72.65,1433")
    uid = os.getenv("UID", "sa")
    pwd = os.getenv("PWD", "Minhtam01@")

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


def _execute_sql_script(cursor, script_path: Path, script_description: str):
    """Helper function to read a .sql file and execute it block-by-block separated by GO."""
    if not script_path.exists():
        raise FileNotFoundError(f"{script_description} not found at {script_path}")

    sql_content = script_path.read_text(encoding="utf-8")
    
    # Split statements by standard SQL Server GO delimiter
    statements = re.split(r"^\s*GO\s*$", sql_content, flags=re.MULTILINE | re.IGNORECASE)
    for stmt in statements:
        stmt = stmt.strip()
        if stmt:
            cursor.execute(stmt)
            
    print(f"[+] {script_description} applied successfully.")


def init_database():
    """
    Initializes the SQL Server database schema and triggers:
    1. Connects to 'master' and creates the target database if it does not exist.
    2. Reads and executes schema.sql to generate all 12 ERD tables and relationships.
    3. Reads and safely creates/updates all database business rule triggers from trigger.sql.
    """
    db_name = os.getenv("DATABASE", "UniFlowDB")
    print(f"[*] Initializing database and triggers for '{db_name}'...")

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

    # Step 2: Connect to target database and execute schema.sql and trigger.sql
    try:
        db_conn = _get_connection(db_name)
    except Exception as e:
        raise ConnectionError(f"Failed to connect to '{db_name}': {e}")

    try:
        cursor = db_conn.cursor()
        base_dir = Path(__file__).parent

        # 2.1 Apply Database Schema
        schema_path = base_dir / "schema.sql"
        print("[*] Applying database schema...")
        _execute_sql_script(cursor, schema_path, "Schema script")

        # 2.2 Apply Triggers Safely
        trigger_path = base_dir / "trigger.sql"
        print("[*] Applying business rule triggers safely...")
        
        if trigger_path.exists():
            trigger_sql_content = trigger_path.read_text(encoding="utf-8")
            
            # Extract trigger names using regex to handle safe replacement (DROP IF EXISTS + CREATE)
            trigger_names = re.findall(r"CREATE\s+TRIGGER\s+(\[?\w+\]?)", trigger_sql_content, re.IGNORECASE)
            
            safe_trigger_scripts = []
            for t_name in trigger_names:
                clean_name = t_name.replace("[", "").replace("]", "")
                drop_statement = f"""
                IF OBJECT_ID ('dbo.{clean_name}', 'TR') IS NOT NULL
                    DROP TRIGGER [{clean_name}];
                GO
                """
                safe_trigger_scripts.append(drop_statement)
            
            # Combine safe drop wrapper with original trigger scripts
            combined_trigger_script = "\n".join(safe_trigger_scripts) + "\n" + trigger_sql_content
            
            # Execute combined script block-by-block
            trigger_statements = re.split(r"^\s*GO\s*$", combined_trigger_script, flags=re.MULTILINE | re.IGNORECASE)
            for stmt in trigger_statements:
                stmt = stmt.strip()
                if stmt:
                    cursor.execute(stmt)
                    
            print("[+] All triggers successfully initialized/updated safely.")
        else:
            print("[!] trigger.sql not found, skipping trigger creation.")

        # Step 3: Verify created tables and triggers
        cursor.execute("""
            SELECT TABLE_NAME
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_TYPE = 'BASE TABLE'
            ORDER BY TABLE_NAME
        """)
        tables = [row[0] for row in cursor.fetchall()]
        print(f"[+] Verified {len(tables)} tables in '{db_name}': {', '.join(tables)}")

        cursor.execute("""
            SELECT name 
            FROM sys.triggers 
            WHERE is_ms_shipped = 0
        """)
        triggers = [row[0] for row in cursor.fetchall()]
        print(f"[+] Active database triggers ({len(triggers)}): {', '.join(triggers)}")

    finally:
        db_conn.close()


if __name__ == "__main__":
    init_database()