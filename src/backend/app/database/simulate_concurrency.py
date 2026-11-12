import os
import time
import threading
import pyodbc
from dotenv import load_dotenv
from .database_connection import get_db_connection

load_dotenv()


def _get_raw_connection():
    """Returns a direct connection to UniFlowDB with autocommit=False for transactions."""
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
    return pyodbc.connect(conn_str, autocommit=False)


def setup_simulation_environment():
    """Prepares a sample project, users, and a task in 'to-do' status."""
    conn = _get_raw_connection()
    try:
        cursor = conn.cursor()

        # Ensure base user and project exist
        cursor.execute("SELECT TOP 1 [id] FROM [User]")
        row = cursor.fetchone()
        if not row:
            cursor.execute("INSERT INTO [User] ([name], [password]) VALUES ('Alice Dev', 'pw1'), ('Bob Dev', 'pw2');")
            conn.commit()

        cursor.execute("SELECT TOP 2 [id] FROM [User] ORDER BY [id]")
        user_ids = [r[0] for r in cursor.fetchall()]
        u1, u2 = user_ids[0], user_ids[1] if len(user_ids) > 1 else user_ids[0]

        cursor.execute("SELECT TOP 1 [id] FROM [Project]")
        row = cursor.fetchone()
        if not row:
            cursor.execute(f"INSERT INTO [Project] ([name], [server_id], [platform], [manager_id]) VALUES ('Concurrency Test Project', 'srv_1', 'Discord', {u1});")
            conn.commit()

        cursor.execute("SELECT TOP 1 [id] FROM [Project]")
        p_id = cursor.fetchone()[0]

        # Create a fresh task for the simulation
        cursor.execute(f"""
            INSERT INTO [Task] ([description], [status], [user_id], [project_id])
            VALUES ('Critical Bug Fix (High Priority)', 'to-do', {u1}, {p_id});
        """)
        cursor.execute("SELECT @@IDENTITY;")
        task_id = cursor.fetchone()[0]
        conn.commit()

        return task_id, u1, u2
    finally:
        conn.close()


def cleanup_simulation_task(task_id: int):
    """Cleans up the temporary task created for the simulation."""
    conn = _get_raw_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(f"DELETE FROM [Task] WHERE [id] = {task_id};")
        conn.commit()
    finally:
        conn.close()


# =============================================================================
# SIMULATION 1: Exclusive Lock Timeout Conflict (Person 1 delays, Person 2 times out)
# =============================================================================
def simulate_lock_conflict(task_id: int, user_a_id: int, user_b_id: int):
    """
    Simulates:
    - User A presses 'Claim Task' -> acquires exclusive row lock on Task, but has a 3-second delay.
    - User B presses 'Claim Task' 0.5s later -> tries to acquire lock on the same Task.
    - Because User B has a 1-second lock timeout, User B's request FAILS with Lock Timeout!
    """
    print("\n" + "=" * 65)
    print(" SCENARIO 1: Concurrent Task Claim with Lock Timeout Conflict")
    print("=" * 65)
    print(f"Target Task ID: {task_id} (Initial Status: 'to-do')")
    print("Two developers press 'Claim Task' at virtually the same time:\n")

    results = {}

    def worker_user_a():
        conn = _get_raw_connection()
        try:
            cursor = conn.cursor()
            print("[User A] Pressed 'Claim Task'. Beginning transaction...")
            cursor.execute(f"""
                -- Lock row exclusively with XLOCK
                UPDATE [Task] WITH (UPDLOCK, ROWLOCK)
                SET [status] = 'on-going', [user_id] = {user_a_id}
                WHERE [id] = {task_id};
            """)
            print("[User A] Lock acquired on task! Simulating 3.0s slow network delay...")
            time.sleep(3.0)

            conn.commit()
            results["User_A"] = "SUCCESS (Claimed Task & Committed)"
            print("[User A] Delay finished. Committed transaction successfully.")
        except Exception as e:
            results["User_A"] = f"FAILED: {e}"
            conn.rollback()
        finally:
            conn.close()

    def worker_user_b():
        time.sleep(0.5)  # Presses 0.5s after User A
        conn = _get_raw_connection()
        try:
            cursor = conn.cursor()
            # Set lock timeout to 1500ms (1.5s)
            cursor.execute("SET LOCK_TIMEOUT 1500;")
            print("[User B] Pressed 'Claim Task' (0.5s later). Attempting to update same task...")

            cursor.execute(f"""
                UPDATE [Task]
                SET [status] = 'on-going', [user_id] = {user_b_id}
                WHERE [id] = {task_id};
            """)
            conn.commit()
            results["User_B"] = "SUCCESS"
            print("[User B] Successfully claimed task.")
        except pyodbc.OperationalError as oe:
            results["User_B"] = f"CONFLICT / FAILED (Lock Timeout: {oe.args[1].split(']')[-1].strip()})"
            print(f"[User B] [!] CONFLICT DETECTED: Operation timed out waiting for User A's lock!")
            conn.rollback()
        except Exception as e:
            results["User_B"] = f"FAILED: {e}"
            conn.rollback()
        finally:
            conn.close()

    t1 = threading.Thread(target=worker_user_a)
    t2 = threading.Thread(target=worker_user_b)

    t1.start()
    t2.start()

    t1.join()
    t2.join()

    print("\n--- Outcome Summary ---")
    for user, outcome in results.items():
        print(f"  * {user}: {outcome}")


# =============================================================================
# SIMULATION 2: Optimistic Check Collision (Duplicate Claim Detection)
# =============================================================================
def simulate_atomic_precondition_conflict(task_id: int, user_a_id: int, user_b_id: int):
    """
    Simulates:
    - User A and User B both view Task in 'to-do' state.
    - User A starts processing, but experiences a 2-second delay.
    - User B acts fast (no delay), claiming the task and changing status to 'on-going'.
    - User A wakes up and attempts to claim the task expecting status 'to-do'.
    - User A's update affects 0 rows -> Fails with Concurrency Conflict!
    """
    print("\n" + "=" * 65)
    print(" SCENARIO 2: Optimistic Concurrency Conflict (Lost Update Prevention)")
    print("=" * 65)

    # Reset task back to 'to-do'
    reset_conn = _get_raw_connection()
    reset_cursor = reset_conn.cursor()
    reset_cursor.execute(f"UPDATE [Task] SET [status] = 'to-do', [user_id] = {user_a_id} WHERE [id] = {task_id};")
    reset_conn.commit()
    reset_conn.close()

    results = {}

    def worker_user_a():
        conn = _get_raw_connection()
        try:
            cursor = conn.cursor()
            print("[User A] Reads task: Status is 'to-do'. Begins claim process...")
            print("[User A] Slow client: 2.0s delay before writing to database...")
            time.sleep(2.0)

            # Atomic conditional update (only claim if STILL 'to-do')
            cursor.execute(f"""
                UPDATE [Task]
                SET [status] = 'on-going', [user_id] = {user_a_id}
                WHERE [id] = {task_id} AND [status] = 'to-do';
            """)
            rows_affected = cursor.rowcount
            if rows_affected == 0:
                results["User_A"] = "CONFLICT / REJECTED (Task was already modified by another user!)"
                print("[User A] [!] CONFLICT: 0 rows updated! Task is no longer in 'to-do' state.")
                conn.rollback()
            else:
                conn.commit()
                results["User_A"] = "SUCCESS"
        finally:
            conn.close()

    def worker_user_b():
        time.sleep(0.3)  # Starts 0.3s after User A
        conn = _get_raw_connection()
        try:
            cursor = conn.cursor()
            print("[User B] Fast client: Reads task and claims immediately...")
            cursor.execute(f"""
                UPDATE [Task]
                SET [status] = 'on-going', [user_id] = {user_b_id}
                WHERE [id] = {task_id} AND [status] = 'to-do';
            """)
            if cursor.rowcount > 0:
                conn.commit()
                results["User_B"] = "SUCCESS (Claimed task first)"
                print("[User B] [✓] Successfully claimed task and committed!")
            else:
                conn.rollback()
                results["User_B"] = "REJECTED"
        finally:
            conn.close()

    t1 = threading.Thread(target=worker_user_a)
    t2 = threading.Thread(target=worker_user_b)

    t1.start()
    t2.start()

    t1.join()
    t2.join()

    print("\n--- Outcome Summary ---")
    for user, outcome in results.items():
        print(f"  * {user}: {outcome}")


# =============================================================================
# SIMULATION 3: Cross-Resource Deadlock (SQL Server Error 1205)
# =============================================================================
def simulate_deadlock_conflict(task_id: int):
    """
    Simulates classic deadlock:
    - Thread 1 locks Task 1, then attempts to lock Task 2.
    - Thread 2 locks Task 2, then attempts to lock Task 1.
    - MS SQL Server detects the cyclical deadlock and kills one thread as the Deadlock Victim!
    """
    print("\n" + "=" * 65)
    print(" SCENARIO 3: Direct Transaction Deadlock (SQL Server Error 1205)")
    print("=" * 65)

    # Create second task for cross-locking
    conn = _get_raw_connection()
    cursor = conn.cursor()
    cursor.execute(f"SELECT [project_id], [user_id] FROM [Task] WHERE [id] = {task_id};")
    p_id, u_id = cursor.fetchone()
    cursor.execute(f"INSERT INTO [Task] ([description], [status], [user_id], [project_id]) VALUES ('Task 2 for Deadlock', 'to-do', {u_id}, {p_id});")
    cursor.execute("SELECT @@IDENTITY;")
    task_2_id = cursor.fetchone()[0]
    conn.commit()
    conn.close()

    results = {}

    def thread_1():
        c = _get_raw_connection()
        try:
            cur = c.cursor()
            print("[Thread 1] Locking Task A...")
            cur.execute(f"UPDATE [Task] SET [description] = 'Updated by T1' WHERE [id] = {task_id};")
            time.sleep(1.0)  # Hold lock on Task A and wait

            print("[Thread 1] Now attempting to lock Task B...")
            cur.execute(f"UPDATE [Task] SET [description] = 'Updated by T1' WHERE [id] = {task_2_id};")
            c.commit()
            results["Thread_1"] = "SUCCESS"
        except pyodbc.Error as e:
            results["Thread_1"] = f"DEADLOCK VICTIM (Error 1205: {e.args[1].split(']')[-1].strip()})"
            print("[Thread 1] [!] DEADLOCK: Terminated as deadlock victim by SQL Server engine!")
            c.rollback()
        finally:
            c.close()

    def thread_2():
        time.sleep(0.2)
        c = _get_raw_connection()
        try:
            cur = c.cursor()
            print("[Thread 2] Locking Task B...")
            cur.execute(f"UPDATE [Task] SET [description] = 'Updated by T2' WHERE [id] = {task_2_id};")
            time.sleep(1.0)  # Hold lock on Task B and wait

            print("[Thread 2] Now attempting to lock Task A...")
            cur.execute(f"UPDATE [Task] SET [description] = 'Updated by T2' WHERE [id] = {task_id};")
            c.commit()
            results["Thread_2"] = "SUCCESS"
        except pyodbc.Error as e:
            results["Thread_2"] = f"DEADLOCK VICTIM (Error 1205: {e.args[1].split(']')[-1].strip()})"
            print("[Thread 2] [!] DEADLOCK: Terminated as deadlock victim by SQL Server engine!")
            c.rollback()
        finally:
            c.close()

    t1 = threading.Thread(target=thread_1)
    t2 = threading.Thread(target=thread_2)

    t1.start()
    t2.start()

    t1.join()
    t2.join()

    # Cleanup Task 2
    cleanup_simulation_task(task_2_id)

    print("\n--- Outcome Summary ---")
    for t_name, outcome in results.items():
        print(f"  * {t_name}: {outcome}")


def run_all_simulations():
    print("Preparing simulation environment...")
    task_id, u1, u2 = setup_simulation_environment()
    try:
        # 1. Lock timeout
        simulate_lock_conflict(task_id, u1, u2)

        # 2. Optimistic concurrency conflict
        simulate_atomic_precondition_conflict(task_id, u1, u2)

        # 3. Deadlock simulation
        simulate_deadlock_conflict(task_id)

    finally:
        print("\nCleaning up temporary simulation test tasks...")
        cleanup_simulation_task(task_id)
        print("[+] Cleanup complete.")


if __name__ == "__main__":
    run_all_simulations()
