from pydantic import BaseModel
from typing import Optional, List


class ProjectMember(BaseModel):
    user_name: str
    messaging_account_id: str
    role: int


class AddProjectRequest(BaseModel):
    members: list[ProjectMember]


class ExtractedTaskItem(BaseModel):
    title: str
    description: Optional[str] = ""
    user_id: Optional[int] = None
    user_name: Optional[str] = None
    due_date: Optional[str] = None
    resources: Optional[List[str]] = []


class BatchSaveTasksRequest(BaseModel):
    project_id: int
    tasks: List[ExtractedTaskItem]
