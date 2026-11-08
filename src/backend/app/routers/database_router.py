from ..services.database_services import query_username,add_project, get_roles
from ..database.schema import AddProjectRequest

from fastapi import APIRouter, HTTPException
import logging
router = APIRouter()
logger = logging.getLogger(__name__)

@router.post("/query-username")
def query_username_route(query: str):
    return query_username(query)

@router.post("/add-project")
def add_project_route(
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
        raise HTTPException(
            status_code=500,
            detail="Failed to create project."
        )

@router.get("/roles")
def get_roles_route():
    try:
        roles = get_roles()
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error retrieving roles: {e}")
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve roles."
        )