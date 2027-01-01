import hmac
import os
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from api._db import get_db, get_stats_config, read_json, send_json


def _is_authorized(body: dict, headers) -> bool:
    expected = os.environ.get("ADMIN_SECRET", "Dhyey2974")
    provided = str(headers.get("X-Admin-Secret") or body.get("adminSecret") or "")
    return hmac.compare_digest(provided, expected)


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            body = read_json(self)
            if not _is_authorized(body, self.headers):
                send_json(self, 401, {"error": "Invalid admin secret."})
                return

            db = get_db()
            action = str(body.get("action") or "status")

            if action == "stopEditing":
                stop = bool(body.get("stop", True))
                db["bot_controls"].update_one(
                    {"_id": "global"},
                    {"$set": {"stopEditing": stop, "updatedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "setPriority":
                priority = str(body.get("priority", "normal"))
                if priority not in ("high", "normal", "low"):
                    send_json(self, 400, {"error": "Priority must be high, normal, or low."})
                    return
                db["bot_controls"].update_one(
                    {"_id": "global"},
                    {"$set": {"queuePriority": priority, "updatedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "ban":
                uid = int(body["telegramUserId"])
                db["banned_users"].update_one(
                    {"telegramUserId": uid},
                    {"$set": {"telegramUserId": uid, "bannedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "unban":
                uid = int(body["telegramUserId"])
                db["banned_users"].delete_one({"telegramUserId": uid})
            elif action == "setApkUrls":
                raw_urls = body.get("apkUrls") or []
                if isinstance(raw_urls, str):
                    raw_urls = [u.strip() for u in raw_urls.splitlines() if u.strip()]
                clean_urls = [str(u).strip() for u in raw_urls if str(u).strip().startswith("http")]
                db["bot_controls"].update_one(
                    {"_id": "global"},
                    {"$set": {"apkUrls": clean_urls, "updatedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "setAutoCopy":
                text = str(body.get("autoCopyText") or "")
                db["bot_controls"].update_one(
                    {"_id": "global"},
                    {"$set": {"autoCopyText": text, "updatedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "setChatMedia":
                unlocked = bool(body.get("unlocked", False))
                db["bot_controls"].update_one(
                    {"_id": "global"},
                    {"$set": {"chatMediaUnlocked": unlocked, "updatedAt": datetime.now(timezone.utc)}},
                    upsert=True,
                )
            elif action == "setFakeStats":
                db["bot_controls"].update_one(
                    {"_id": "stats_config"},
                    {
                        "$set": {
                            "enabled": bool(body.get("enabled", False)),
                            "likesMin": max(0, int(body.get("likesMin", 1000))),
                            "likesMax": max(0, int(body.get("likesMax", 2000))),
                            "sharesMin": max(0, int(body.get("sharesMin", 500))),
                            "sharesMax": max(0, int(body.get("sharesMax", 1500))),
                            "uploadsMin": max(0, int(body.get("uploadsMin", 100))),
                            "uploadsMax": max(0, int(body.get("uploadsMax", 500))),
                            "updatedAt": datetime.now(timezone.utc),
                        }
                    },
                    upsert=True,
                )

            controls = db["bot_controls"].find_one({"_id": "global"}) or {}
            banned_list = [d["telegramUserId"] for d in db["banned_users"].find({})]
            stats_cfg = get_stats_config(db)
            total_uploads = db["uploads"].count_documents({})

            send_json(
                self,
                200,
                {
                    "ok": True,
                    "stopEditing": bool(controls.get("stopEditing", False)),
                    "queuePriority": controls.get("queuePriority", "normal"),
                    "apkUrls": controls.get("apkUrls", []),
                    "autoCopyText": controls.get("autoCopyText", ""),
                    "chatMediaUnlocked": bool(controls.get("chatMediaUnlocked", False)),
                    "bannedUsers": banned_list,
                    "statsConfig": stats_cfg,
                    "totalUploads": total_uploads,
                },
            )
        except Exception as exc:
            send_json(self, 500, {"error": str(exc)})
