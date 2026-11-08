from ..database.database_connection import get_db_connection
import pandas as pd
import logging
from ..database.schema import ProjectMember

logger = logging.getLogger(__name__)

def query_username(query:str):
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("select user_name from [User] where user_name like ?", (f"%{query}%",))
            usernames = [row[0] for row in cursor.fetchall()]
            logger.info(f"Usernames matching '{query}': {usernames}")
            return usernames
        except Exception as e:
            print(f"Error executing query: {e}")
        finally:
            conn.close()

def add_project(name: str, server_id: str, platform: str, members: list[ProjectMember]):
    conn = get_db_connection()

    if conn:
        try:
            refined_members=[]
            manager_id = None
            for member in members:
                
                print(f"Member: user_name={member.user_name}, messaging_account_id={member.messaging_account_id}, role={member.role}")

                cursor = conn.cursor()
                cursor.execute("SELECT id FROM [User] WHERE user_name = ?", member.user_name)
                row = cursor.fetchone()
                if row is None:
                    raise ValueError(f"User '{member.user_name}' not found in the database.")
                user_id = row[0]
                print(f"User ID for '{member.user_name}': {user_id}")
                refined_members.append({"user_id": user_id, "messaging_account_id": member.messaging_account_id, "role": member.role})
                
            if platform.lower() not in ["discord", "telegram"]:
                raise ValueError("Invalid platform. Must be 'discord' or 'telegram'.")
            platform = platform.lower().capitalize()
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO Project (name, server_id, platform)
                OUTPUT INSERTED.id
                VALUES (?, ?, ?)
            """, (name, server_id, platform))
            if cursor.rowcount == 0:
                raise ValueError(f"Failed to insert project '{name}' into the database.")
            project_id = cursor.fetchone()[0]
            conn.commit()
            logger.info(f"Project '{name}' added successfully.")

            for member in refined_members:
                cursor.execute("INSERT INTO Project_Member (project_id, user_id, messaging_account_id, role_id) VALUES (?, ?, ?, ?)", (project_id, member["user_id"], member["messaging_account_id"], member["role"]))
            conn.commit()
            logger.info(f"Project members for project '{name}' added successfully.")
            return {
                        "success": True,
                        "message": f"Project '{name}' added successfully.",
                        "project_id": project_id
                    }
        except Exception as e:
            conn.rollback()
            logger.error(f"Error adding project '{name}': {e}")
        finally:
            conn.close()

def get_roles():
    conn = get_db_connection()

    if conn:
        try:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM Role")
            roles = [{"id": row[0], "name": row[1]} for row in cursor.fetchall()]
            logger.info(f"Roles retrieved successfully: {roles}")
            return roles
        except Exception as e:
            logger.error(f"Error retrieving roles: {e}")
        finally:
            conn.close()