from http.server import BaseHTTPRequestHandler
from bson import ObjectId
from api._db import get_db, get_stats_config, read_json, send_json, serialize_upload


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            body = read_json(self)
            media_id = str(body.get("mediaId") or "").strip()
            action = str(body.get("type") or "").strip()
            if not media_id or action not in ("like", "share"):
                send_json(self, 400, {"error": "Invalid mediaId or interaction type."})
                return

            db = get_db()
            field = "likes" if action == "like" else "shares"
            oid = ObjectId(media_id)
            db["uploads"].update_one({"_id": oid}, {"$inc": {field: 1}})
            doc = db["uploads"].find_one({"_id": oid})
            if not doc:
                send_json(self, 404, {"error": "Media not found."})
                return

            stats_cfg = get_stats_config(db)
            serialized = serialize_upload(doc, stats_cfg)
            send_json(self, 200, {"ok": True, "likes": serialized["likes"], "shares": serialized["shares"]})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
