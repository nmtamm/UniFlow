# main.py
import uvicorn
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment variables
load_dotenv()
logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

# Import routers
from .routers import database_router

app = FastAPI(debug=True)

origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://192.168.10.107:5173/",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(database_router.router, prefix="/api")

# Try curl GET request to test the database connection
# curl -X GET "http://localhost:8000/api/test-database-connection" -H "accept: application/json"

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
