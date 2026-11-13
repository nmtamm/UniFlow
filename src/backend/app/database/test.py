from .database_connection import get_db_connection
import pandas as pd


def test_database_connection():
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("Select * from [User]")
            columns = [column[0] for column in cursor.description]
            data = cursor.fetchall()

            df = pd.DataFrame.from_records(data, columns=columns)
            print("Database connection successful. Retrieved data:")
            print(df)
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()


def add_user():
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("Select * from [User]")
            columns = [column[0] for column in cursor.description]
            data = cursor.fetchall()

            df = pd.DataFrame.from_records(data, columns=columns)
            print("Database connection successful. Retrieved data:")
            print(df)
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()
