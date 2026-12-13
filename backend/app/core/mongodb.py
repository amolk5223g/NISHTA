import logging
from typing import Optional
from pymongo import MongoClient
from pymongo.database import Database
from backend.app.core.config import settings

logger = logging.getLogger("mongodb")

_client: Optional[MongoClient] = None
_db: Optional[Database] = None


def get_mongo_client() -> Optional[MongoClient]:
    global _client
    if _client is None and settings.MONGODB_URI:
        try:
            _client = MongoClient(
                settings.MONGODB_URI,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
            )
            # Verify connectivity
            _client.admin.command("ping")
            logger.info("Connected to MongoDB Atlas successfully.")
        except Exception as e:
            logger.error(f"Failed to connect to MongoDB Atlas: {e}")
            _client = None
    return _client


def get_mongo_db() -> Optional[Database]:
    global _db
    if _db is None:
        client = get_mongo_client()
        if client:
            _db = client[settings.MONGODB_DB_NAME]
    return _db


def check_mongo_health() -> str:
    try:
        client = get_mongo_client()
        if not client:
            return "not_configured_or_connection_failed"
        client.admin.command("ping")
        return "connected"
    except Exception as e:
        return f"unhealthy: {str(e)}"

