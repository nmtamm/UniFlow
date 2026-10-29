import pandas as pd
from .database_connection import get_db_connection


def test_database_connection():
    """Simple test to verify database connectivity and basic querying."""
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT DB_NAME() AS [Database], @@VERSION AS [SQL_Server_Version]")
            columns = [column[0] for column in cursor.description]
            data = cursor.fetchall()

            df = pd.DataFrame.from_records(data, columns=columns)
            print("Database connection successful. Info:")
            print(df.to_string(index=False))

            # Fetch top rows from User table if populated
            try:
                cursor.execute("SELECT TOP 5 [id], [name] FROM [User]")
                u_cols = [c[0] for c in cursor.description]
                u_data = cursor.fetchall()
                if u_data:
                    u_df = pd.DataFrame.from_records(u_data, columns=u_cols)
                    print("\nSample User records:")
                    print(u_df.to_string(index=False))
            except Exception:
                pass

        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()


if __name__ == "__main__":
    test_database_connection()
