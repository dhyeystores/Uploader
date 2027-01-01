from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from api._db import get_db, read_json, send_json


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            body = read_json(self)
            url = str(body.get("url") or "").strip()
            kind = str(body.get("kind") or "media").strip()
            filename = str(body.get("filename") or "media").strip()
            mime_type = str(body.get("mimeType") or "application/octet-stream").strip()
            size_formatted = str(body.get("sizeFormatted") or "").strip()
            try:
                user_id = int(body.get("telegramUserId") or 0)
            except (TypeError, ValueError):
                user_id = 0

            if kind == "profile":
                display_name = str(body.get("displayName") or "").strip()[:50]
                try:
                    age = int(body.get("age") or 0)
                except (TypeError, ValueError):
                    age = 0
                if age and (age < 13 or age > 120):
                    send_json(self, 400, {"error": "Age must be between 13 and 120."})
                    return
                update_fields = {"telegramUserId": user_id, "updatedAt": datetime.now(timezone.utc)}
                if display_name:
                    update_fields["displayName"] = display_name
                if age:
                    update_fields["age"] = age
                db["user_profiles"].update_one(
                    {"telegramUserId": user_id},
                    {"$set": update_fields},
                    upsert=True,
                )
                send_json(self, 200, {"ok": True, "displayName": display_name, "age": age or None})
                return

            if not url.startswith("https://") or user_id <= 0:
                send_json(self, 400, {"error": "Valid url and telegramUserId are required."})
                return

            db = get_db()
            if db["banned_users"].find_one({"telegramUserId": user_id}):
                send_json(self, 403, {"error": "This user is banned from uploading."})
                return

            if kind == "avatar":
                db["user_profiles"].update_one(
                    {"telegramUserId": user_id},
                    {
                        "$set": {
                            "telegramUserId": user_id,
                            "avatarUrl": url,
                            "updatedAt": datetime.now(timezone.utc),
                        }
                    },
                    upsert=True,
                )
                send_json(self, 200, {"ok": True, "avatarUrl": url})
                return

            doc = {
                "telegramUserId": user_id,
                "username": body.get("username"),
                "firstName": body.get("firstName") or f"User {user_id}",
                "url": url,
                "filename": filename,
                "sizeFormatted": size_formatted,
                "mimeType": mime_type,
                "likes": 0,
                "shares": 0,
                "createdAt": datetime.now(timezone.utc),
            }
            res = db["uploads"].insert_one(doc)
            send_json(self, 200, {"ok": True, "id": str(res.inserted_id)})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
