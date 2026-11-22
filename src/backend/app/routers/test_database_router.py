from ....database.test import test_database_connection, add_user

from fastapi import FastAPI, APIRouter
import logging

router = APIRouter()

logger = logging.getLogger(__name__)


@router.get("/test-database")
def test():
    test_database_connection()

@router.get("/add-user")
def add():
    add_user()
