from http.server import BaseHTTPRequestHandler
from api._db import DESCENDING, get_db, get_stats_config, read_json, send_json, serialize_upload


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self._handle(20, 0)

    def do_POST(self):
        try:
            body = read_json(self)
            limit = min(50, max(1, int(body.get("limit") or 20)))
            offset = max(0, int(body.get("offset") or 0))
        except Exception:
            limit = 20
            offset = 0
        self._handle(limit, offset)

    def _handle(self, limit: int, offset: int):
        try:
            db = get_db()
            stats_cfg = get_stats_config(db)
            controls = db["bot_controls"].find_one({"_id": "global"}) or {}
            apk_urls = controls.get("apkUrls") or []
            auto_copy_text = controls.get("autoCopyText") or ""
            profiles = {
                d["telegramUserId"]: d
                for d in db["user_profiles"].find({})
            }
            total = db["uploads"].count_documents({})
            rows = list(
                db["uploads"]
                .find({})
                .sort("_id", DESCENDING)
                .skip(offset)
                .limit(limit)
            )
            items = []
            for r in rows:
                item = serialize_upload(r, stats_cfg)
                prof = profiles.get(item["telegramUserId"]) or {}
                item["avatarUrl"] = prof.get("avatarUrl")
                if prof.get("displayName"):
                    item["firstName"] = prof["displayName"]
                if prof.get("age"):
                    item["age"] = prof["age"]
                items.append(item)
            send_json(
                self,
                200,
                {
                    "items": items,
                    "total": total,
                    "hasMore": (offset + len(items)) < total,
                    "fakeStatsEnabled": stats_cfg["enabled"],
                    "apkUrls": apk_urls,
                    "autoCopyText": auto_copy_text,
                },
            )
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
