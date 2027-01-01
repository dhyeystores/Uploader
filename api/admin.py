import hashlib
import hmac
import json
import os
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from api._db import get_db, get_stats_config, read_json, send_json


def _collect_tgcloud_sources() -> tuple[dict, dict]:
    root = Path(os.getcwd()) / "tgcloud"
    manifest = {}
    changed_sources = {}
    for file_path in root.rglob("*.js"):
        rel = file_path.relative_to(root).as_posix()
        mod = rel[:-3]
        content = file_path.read_text(encoding="utf-8")
        digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
        manifest[mod] = digest
        changed_sources[mod] = content
    return manifest, changed_sources


def _post_json_external(url: str, payload: dict, headers: dict | None = None) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", **(headers or {})},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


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
            elif action == "syncCommands":
                bot_token = str(body.get("botToken") or os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
                if not bot_token:
                    send_json(self, 400, {"error": "Provide a Bot API token."})
                    return
                commands = [
                    {"command": "start", "description": "Show your Telegram ID and web links"},
                    {"command": "help", "description": "Show all commands and usage"},
                    {"command": "editall", "description": "Request admin approval to edit previous media"},
                    {"command": "setpin", "description": "Set a 4-8 digit PIN for your profile"},
                    {"command": "removepin", "description": "Remove your profile PIN"},
                ]
                res = _post_json_external(
                    f"https://api.telegram.org/bot{bot_token}/setMyCommands",
                    {"commands": commands},
                )
                send_json(self, 200, {"ok": True, "telegramResult": res})
                return
            elif action == "deployBot":
                tgcloud_token = str(body.get("tgcloudToken") or "").strip()
                if ":" not in tgcloud_token or not tgcloud_token.split(":")[0].startswith("app"):
                    send_json(self, 400, {"error": "Invalid tgcloud token (expected app<id>:<secret>)."})
                    return
                app_id = tgcloud_token.split(":", 1)[0]
                manifest, changed_sources = _collect_tgcloud_sources()
                res = _post_json_external(
                    f"https://cloud.telegram.org/{app_id}/manage/deploy",
                    {"manifest": manifest, "changed_sources": changed_sources},
                    {"Authorization": f"Bearer {tgcloud_token}"},
                )
                send_json(self, 200, {"ok": True, "deployResult": res})
                return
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
