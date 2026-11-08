from pydantic import BaseModel
class ProjectMember(BaseModel):
    user_name: str
    messaging_account_id: str
    role:int

class AddProjectRequest(BaseModel):
    members: list[ProjectMember]