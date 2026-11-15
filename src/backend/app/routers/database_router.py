from ..services.database_services import (
    query_username,
    add_project,
    get_roles,
    get_projects,
    get_role,
)
from ..database.schema import AddProjectRequest

from fastapi import APIRouter, HTTPException
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/query-username")
def query_username_route(query: str):
    return query_username(query)


@router.post("/add-project")
def add_project_router(
    name: str,
    server_id: str,
    platform: str,
    request: AddProjectRequest,
):
    members = request.members

    try:
        result = add_project(name, server_id, platform, members)
        return result

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    except Exception as e:
        raise HTTPException(status_code=500, detail="Failed to create project.")


@router.get("/roles")
def get_roles_router():
    try:
        roles = get_roles()
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error retrieving roles: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve roles.")


@router.get("/{user_id}/projects")
def get_projects_router(user_id: int):
    try:
        projects = get_projects(user_id)
        return projects
    except Exception as e:
        logger.error(f"Error retrieving projects: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve projects.")


@router.get("/{user_id}/projects/{project_id}/role")
def get_project_role(user_id: int, project_id: int):
    try:
        role = get_role(user_id, project_id)
        return role
    except Exception as e:
        logger.error(
            f"Error retrieving role for user {user_id} in project {project_id}: {e}"
        )
        raise HTTPException(status_code=500, detail="Failed to retrieve role.")
