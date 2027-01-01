import hmac
import os
from http.server import BaseHTTPRequestHandler
from bson import ObjectId
from api._db import get_db, read_json, send_json, verify_pin

ADMIN_USER_ID = 1123135015


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            body = read_json(self)
            media_id = str(body.get("mediaId") or "").strip()
            if not media_id:
                send_json(self, 400, {"error": "mediaId is required."})
                return

            db = get_db()
            oid = ObjectId(media_id)
            doc = db["uploads"].find_one({"_id": oid})
            if not doc:
                send_json(self, 404, {"error": "Media not found."})
                return

            expected_admin = os.environ.get("ADMIN_SECRET", "Dhyey2974")
            provided_admin = str(self.headers.get("X-Admin-Secret") or body.get("adminSecret") or "")
            is_admin_secret = bool(provided_admin) and hmac.compare_digest(provided_admin, expected_admin)

            try:
                requester_id = int(body.get("telegramUserId") or 0)
            except (TypeError, ValueError):
                requester_id = 0

            owner_id = int(doc.get("telegramUserId") or 0)
            is_authorized = is_admin_secret

            if not is_authorized:
                if requester_id <= 0 or (requester_id != owner_id and requester_id != ADMIN_USER_ID):
                    send_json(
                        self,
                        403,
                        {"error": "Only the uploader or admin can delete this media."},
                    )
                    return

                pin_doc = db["user_pins"].find_one({"telegramUserId": requester_id})
                if pin_doc:
                    provided_pin = str(body.get("pin") or "").strip()
                    if not provided_pin:
                        send_json(
                            self,
                            400,
                            {
                                "error": "PIN required to delete media.",
                                "parameters": {"code": "PIN_REQUIRED", "targetUserId": requester_id},
                            },
                        )
                        return
                    if not verify_pin(provided_pin, pin_doc.get("pinHash", "")):
                        send_json(
                            self,
                            400,
                            {
                                "error": "Incorrect PIN.",
                                "parameters": {"code": "INVALID_PIN", "targetUserId": requester_id},
                            },
                        )
                        return
                is_authorized = True

            db["uploads"].delete_one({"_id": oid})
            send_json(self, 200, {"ok": True, "deletedId": media_id})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
