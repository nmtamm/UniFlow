import pyodbc
import pandas as pd
import os
from dotenv import load_dotenv

pyodbc.pooling = False

load_dotenv()
CONNECTION_STRING = (
    "Driver={ODBC Driver 18 for SQL Server};"
    "Server=" + os.getenv("SERVER") + ";"
    "Database=" + os.getenv("DATABASE") + ";"
    "UID=" + os.getenv("UID") + ";"
    "PWD=" + os.getenv("PWD") + ";"
    "MARS_Connection=Yes;"
    "TrustServerCertificate=yes;"
)


def get_db_connection():
    try:
        conn = pyodbc.connect(CONNECTION_STRING, autocommit=True)
        return conn
    except Exception as e:
        print(f"Error connecting to the database: {e}")
        return None
