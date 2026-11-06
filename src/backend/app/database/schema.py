from pydantic import BaseModel
class ProjectMember(BaseModel):
    user_name: str
    messaging_account_id: str
    role:str

class AddProjectRequest(BaseModel):
    members: list[ProjectMember]