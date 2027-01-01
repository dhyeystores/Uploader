from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from api._db import DESCENDING, get_db, read_json, send_json

_ttl_ensured = False


def _ensure_ttl(db):
    global _ttl_ensured
    if not _ttl_ensured:
        db["universal_chat"].create_index("createdAt", expireAfterSeconds=86400)
        _ttl_ensured = True


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self._list()

    def do_POST(self):
        try:
            body = read_json(self)
            action = str(body.get("action") or "send")
            if action == "list":
                self._list()
                return

            db = get_db()
            _ensure_ttl(db)
            controls = db["bot_controls"].find_one({"_id": "global"}) or {}
            media_unlocked = bool(controls.get("chatMediaUnlocked", False))

            sender_name = str(body.get("senderName") or "Anonymous").strip()[:40] or "Anonymous"
            telegram_user_id = body.get("telegramUserId")
            text = str(body.get("text") or "").strip()[:1000]
            media_url = str(body.get("mediaUrl") or "").strip()
            media_type = str(body.get("mediaType") or "").strip()

            if media_url and not media_unlocked:
                send_json(self, 403, {"error": "Sending media/files in chat is locked by admin."})
                return

            if not text and not media_url:
                send_json(self, 400, {"error": "Message cannot be empty."})
                return

            doc = {
                "senderName": sender_name,
                "telegramUserId": int(telegram_user_id) if telegram_user_id else None,
                "text": text,
                "mediaUrl": media_url or None,
                "mediaType": media_type or None,
                "createdAt": datetime.now(timezone.utc),
            }
            res = db["universal_chat"].insert_one(doc)
            send_json(
                self,
                200,
                {
                    "ok": True,
                    "id": str(res.inserted_id),
                    "chatMediaUnlocked": media_unlocked,
                },
            )
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})

    def _list(self):
        try:
            db = get_db()
            _ensure_ttl(db)
            controls = db["bot_controls"].find_one({"_id": "global"}) or {}
            media_unlocked = bool(controls.get("chatMediaUnlocked", False))
            rows = list(db["universal_chat"].find({}).sort("createdAt", DESCENDING).limit(80))
            rows.reverse()
            items = [
                {
                    "id": str(r["_id"]),
                    "senderName": r.get("senderName") or "Anonymous",
                    "telegramUserId": r.get("telegramUserId"),
                    "text": r.get("text") or "",
                    "mediaUrl": r.get("mediaUrl"),
                    "mediaType": r.get("mediaType"),
                    "createdAt": r["createdAt"].astimezone(timezone.utc).isoformat()
                    if isinstance(r.get("createdAt"), datetime)
                    else "",
                }
                for r in rows
            ]
            send_json(self, 200, {"items": items, "chatMediaUnlocked": media_unlocked})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
