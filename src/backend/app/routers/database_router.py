from ..database.test import test_database_connection

from fastapi import FastAPI, APIRouter
import logging

router = APIRouter()

logger = logging.getLogger(__name__)


@router.get("/test-database")
def test():
    test_database_connection()
