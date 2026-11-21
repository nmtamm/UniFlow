from pydantic import BaseModel


class LoginRequest(BaseModel):
    user_id: int


class ServerRequest(BaseModel):
    user_id: int
