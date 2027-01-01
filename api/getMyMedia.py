from http.server import BaseHTTPRequestHandler
from api._db import DESCENDING, get_db, read_json, send_json, serialize_upload, verify_pin


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            body = read_json(self)
            raw_id = body.get("telegramUserId")
            try:
                target_id = int(raw_id)
            except (TypeError, ValueError):
                target_id = 0

            if target_id <= 0:
                send_json(self, 400, {"error": "Please provide a valid Telegram User ID."})
                return

            db = get_db()
            pin_doc = db["user_pins"].find_one({"telegramUserId": target_id})
            has_pin = pin_doc is not None

            if has_pin:
                provided_pin = str(body.get("pin") or "").strip()
                if not provided_pin:
                    send_json(
                        self,
                        400,
                        {
                            "error": "PIN required to view this Telegram ID.",
                            "parameters": {"code": "PIN_REQUIRED", "targetUserId": target_id},
                        },
                    )
                    return
                if not verify_pin(provided_pin, pin_doc.get("pinHash", "")):
                    send_json(
                        self,
                        400,
                        {
                            "error": "Incorrect PIN.",
                            "parameters": {"code": "INVALID_PIN", "targetUserId": target_id},
                        },
                    )
                    return

            rows = list(
                db["uploads"]
                .find({"telegramUserId": target_id})
                .sort("_id", DESCENDING)
                .limit(200)
            )
            items = [serialize_upload(r) for r in rows]

            send_json(
                self,
                200,
                {
                    "user": {"id": target_id, "first_name": "Web User", "username": None},
                    "targetUserId": target_id,
                    "hasPin": has_pin,
                    "items": items,
                },
            )
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
