import pyodbc
import pandas as pd
import os
from dotenv import load_dotenv

load_dotenv()
CONNECTION_STRING = (
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.getenv("SERVER") + ";"
    "Database=" + os.getenv("DATABASE") + ";"
    "UID=" + os.getenv("UID") + ";"
    "PWD=" + os.getenv("PWD") + ";"
    "TrustServerCertificate=yes;"
)


def get_db_connection():
    server = os.getenv("SERVER", "127.0.0.1,1433")
    database = os.getenv("DATABASE", "UniFlowDB")
    uid = os.getenv("UID", "sa")
    pwd = os.getenv("PWD", "LocalStrongPassword123!")
    conn_str = (
        "Driver={ODBC Driver 18 for SQL Server};"
        f"Server={server};"
        f"Database={database};"
        f"UID={uid};"
        f"PWD={pwd};"
        "TrustServerCertificate=yes;"
    )
    try:
        conn = pyodbc.connect(conn_str, autocommit=True)
        return conn
    except Exception as e:
        print(f"Error connecting to the database: {e}")
        return None
