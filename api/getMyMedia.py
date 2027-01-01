from http.server import BaseHTTPRequestHandler
from api._db import (
    DESCENDING,
    _seeded_range,
    get_db,
    get_stats_config,
    read_json,
    send_json,
    serialize_upload,
    verify_pin,
)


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

            stats_cfg = get_stats_config(db)
            rows = list(
                db["uploads"]
                .find({"telegramUserId": target_id})
                .sort("_id", DESCENDING)
                .limit(200)
            )
            items = [serialize_upload(r, stats_cfg) for r in rows]

            first_name = next((r.get("firstName") for r in rows if r.get("firstName")), None)
            username = next((r.get("username") for r in rows if r.get("username")), None)
            real_uploads = db["uploads"].count_documents({"telegramUserId": target_id})
            total_likes = sum(i["likes"] for i in items)
            total_shares = sum(i["shares"] for i in items)
            if stats_cfg.get("enabled"):
                uploads_count = real_uploads + _seeded_range(
                    f"uploads:{target_id}", stats_cfg["uploadsMin"], stats_cfg["uploadsMax"]
                )
            else:
                uploads_count = real_uploads

            profile_doc = db["user_profiles"].find_one({"telegramUserId": target_id}) or {}
            avatar_url = profile_doc.get("avatarUrl")
            display_name = profile_doc.get("displayName")
            age = profile_doc.get("age")
            controls = db["bot_controls"].find_one({"_id": "global"}) or {}
            apk_urls = controls.get("apkUrls") or []

            send_json(
                self,
                200,
                {
                    "user": {
                        "id": target_id,
                        "first_name": display_name or first_name,
                        "username": username,
                        "avatarUrl": avatar_url,
                        "displayName": display_name,
                        "age": age,
                    },
                    "targetUserId": target_id,
                    "hasPin": has_pin,
                    "apkUrls": apk_urls,
                    "stats": {
                        "uploads": uploads_count,
                        "likes": total_likes,
                        "shares": total_shares,
                    },
                    "items": items,
                },
            )
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
