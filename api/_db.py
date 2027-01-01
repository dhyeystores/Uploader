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


def _seeded_range(seed_key: str, min_val: int, max_val: int) -> int:
    if max_val <= min_val:
        return max(0, min_val)
    h = int(hashlib.sha256(seed_key.encode("utf-8")).hexdigest()[:8], 16)
    return min_val + (h % (max_val - min_val + 1))


def get_stats_config(db) -> dict:
    doc = db["bot_controls"].find_one({"_id": "stats_config"}) or {}
    return {
        "enabled": bool(doc.get("enabled", False)),
        "likesMin": int(doc.get("likesMin", 1000)),
        "likesMax": int(doc.get("likesMax", 2000)),
        "sharesMin": int(doc.get("sharesMin", 500)),
        "sharesMax": int(doc.get("sharesMax", 1500)),
        "uploadsMin": int(doc.get("uploadsMin", 100)),
        "uploadsMax": int(doc.get("uploadsMax", 500)),
    }


def serialize_upload(doc: dict, stats_cfg: dict | None = None) -> dict:
    created = doc.get("createdAt")
    if isinstance(created, datetime):
        created_str = created.astimezone(timezone.utc).isoformat()
    else:
        created_str = str(created or "")

    doc_id = str(doc.get("_id", ""))
    real_likes = int(doc.get("likes", 0))
    real_shares = int(doc.get("shares", 0))

    if stats_cfg and stats_cfg.get("enabled"):
        likes = real_likes + _seeded_range(f"like:{doc_id}", stats_cfg["likesMin"], stats_cfg["likesMax"])
        shares = real_shares + _seeded_range(f"share:{doc_id}", stats_cfg["sharesMin"], stats_cfg["sharesMax"])
    else:
        likes = real_likes
        shares = real_shares

    return {
        "id": doc_id,
        "telegramUserId": doc.get("telegramUserId"),
        "username": doc.get("username"),
        "firstName": doc.get("firstName"),
        "url": doc.get("url"),
        "filename": doc.get("filename"),
        "sizeFormatted": doc.get("sizeFormatted"),
        "mimeType": doc.get("mimeType"),
        "likes": likes,
        "shares": shares,
        "createdAt": created_str,
    }


__all__ = [
    "DESCENDING",
    "get_db",
    "get_stats_config",
    "hash_pin",
    "read_json",
    "send_json",
    "serialize_upload",
    "verify_pin",
    "_seeded_range",
]
