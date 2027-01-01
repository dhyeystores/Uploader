from http.server import BaseHTTPRequestHandler
from api._db import DESCENDING, get_db, get_stats_config, read_json, send_json, serialize_upload


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self._handle(60)

    def do_POST(self):
        try:
            body = read_json(self)
            limit = min(100, max(1, int(body.get("limit") or 60)))
        except Exception:
            limit = 60
        self._handle(limit)

    def _handle(self, limit: int):
        try:
            db = get_db()
            stats_cfg = get_stats_config(db)
            rows = list(db["uploads"].find({}).sort("_id", DESCENDING).limit(limit))
            items = [serialize_upload(r, stats_cfg) for r in rows]
            send_json(self, 200, {"items": items, "fakeStatsEnabled": stats_cfg["enabled"]})
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
