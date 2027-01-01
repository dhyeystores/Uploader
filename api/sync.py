import hmac
import os
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from api._db import get_db, hash_pin, read_json, send_json


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        expected_secret = os.environ.get("BOT_SYNC_SECRET", "uploader_sync_secret_2027")
        provided_secret = self.headers.get("X-Bot-Secret", "")
        if not hmac.compare_digest(provided_secret, expected_secret):
            send_json(self, 401, {"error": "Unauthorized"})
            return

        try:
            body = read_json(self)
            action = body.get("action")
            db = get_db()

            if action == "upload":
                doc = {
                    "telegramUserId": int(body["telegramUserId"]),
                    "username": body.get("username"),
                    "firstName": body.get("firstName"),
                    "url": body["url"],
                    "filename": body["filename"],
                    "sizeFormatted": body.get("sizeFormatted"),
                    "mimeType": body.get("mimeType"),
                    "likes": 0,
                    "shares": 0,
                    "createdAt": datetime.now(timezone.utc),
                }
                res = db["uploads"].insert_one(doc)
                send_json(self, 200, {"ok": True, "id": str(res.inserted_id)})
                return

            if action == "setPin":
                user_id = int(body["telegramUserId"])
                pin = str(body["pin"]).strip()
                db["user_pins"].update_one(
                    {"telegramUserId": user_id},
                    {
                        "$set": {
                            "telegramUserId": user_id,
                            "pinHash": hash_pin(pin),
                            "updatedAt": datetime.now(timezone.utc),
                        }
                    },
                    upsert=True,
                )
                send_json(self, 200, {"ok": True, "hasPin": True})
                return

            if action == "removePin":
                user_id = int(body["telegramUserId"])
                db["user_pins"].delete_one({"telegramUserId": user_id})
                send_json(self, 200, {"ok": True, "hasPin": False})
                return

            if action == "botStatus":
                user_id = body.get("telegramUserId")
                controls = db["bot_controls"].find_one({"_id": "global"}) or {}
                banned = bool(
                    user_id and db["banned_users"].find_one({"telegramUserId": int(user_id)})
                )
                send_json(
                    self,
                    200,
                    {
                        "stopEditing": bool(controls.get("stopEditing", False)),
                        "queuePriority": controls.get("queuePriority", "normal"),
                        "banned": banned,
                    },
                )
                return

            send_json(self, 400, {"error": "Unknown action"})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
