import hashlib
import hmac
import json
import os
from datetime import datetime, timezone
from pymongo import MongoClient, DESCENDING

_client = None


def get_db():
    global _client
    uri = os.environ.get("MONGODB_URI")
    if not uri:
        raise RuntimeError("Missing MONGODB_URI environment variable.")
    if _client is None:
        _client = MongoClient(uri, serverSelectionTimeoutMS=10000)
    return _client["cloud_media"]


def verify_pin(pin: str, stored: str) -> bool:
    if not stored or ":" not in stored:
        return False
    salt, expected_hash = stored.split(":", 1)
    actual_hash = hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(actual_hash, expected_hash)


def hash_pin(pin: str) -> str:
    salt = os.urandom(12).hex()
    digest = hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()
    return f"{salt}:{digest}"


def send_json(handler, status: int, payload: dict):
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def read_json(handler) -> dict:
    length = int(handler.headers.get("Content-Length", "0") or "0")
    if length <= 0:
        return {}
    raw = handler.rfile.read(length).decode("utf-8")
    return json.loads(raw) if raw else {}


def serialize_upload(doc: dict) -> dict:
    created = doc.get("createdAt")
    if isinstance(created, datetime):
        created_str = created.astimezone(timezone.utc).isoformat()
    else:
        created_str = str(created or "")
    return {
        "id": str(doc.get("_id", "")),
        "telegramUserId": doc.get("telegramUserId"),
        "username": doc.get("username"),
        "firstName": doc.get("firstName"),
        "url": doc.get("url"),
        "filename": doc.get("filename"),
        "sizeFormatted": doc.get("sizeFormatted"),
        "mimeType": doc.get("mimeType"),
        "createdAt": created_str,
    }


__all__ = [
    "DESCENDING",
    "get_db",
    "hash_pin",
    "read_json",
    "send_json",
    "serialize_upload",
    "verify_pin",
]
