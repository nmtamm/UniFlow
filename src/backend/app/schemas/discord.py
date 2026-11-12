from pydantic import BaseModel

class LoginRequest(BaseModel):
    user_id: str

class ServerRequest(BaseModel):
    user_id: str