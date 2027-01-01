# Telegram Serverless Media Cloud Bot

A bot and Mini App webpage built for **Telegram Serverless** (`https://core.telegram.org/bots/serverless`) using `@tgcloud/cli`.

## What It Does
1. **Media Messages (`tgcloud/handlers/message.js` & `tgcloud/handlers/channel_post.js`)**:
   - In private/group chats, copies incoming media with an inline **☁️ Upload to Cloud** button.
   - In channels, edits channel media posts directly to attach **☁️ Upload to Cloud**.
2. **Upload & Save Per User (`tgcloud/handlers/callback_query.js` & `tgcloud/schema.js`)**:
   - When a user clicks **☁️ Upload to Cloud**, downloads the file via `api.getFileContent()`, uploads it to `https://media-hosting.dhyeyp254.workers.dev/api/upload`, saves the URL + `telegram_user_id` (`query.from.id`) into the `uploads` SQLite table, and edits the media message with **🔗 Open File**.
3. **Per-User Media API (`tgcloud/endpoints/getMyMedia.js`)**:
   - `POST /api/getMyMedia` verifies `ctx.initData.user.id` and returns all media URLs uploaded by that Telegram user.
4. **Webpage (`web/`)**:
   - Hosted at `https://app8898897855.tgcloud.ai/` (configured via `"static": { "source": "web" }` in `tgcloud.jsonc`).
   - Displays all uploaded media URLs for the current Telegram user with previews, search, open link, and copy URL.

## Commands
```bash
npx tgcloud push          # Deploy modules and web/ Mini App
npx tgcloud migrate --yes # Apply tgcloud/schema.js database changes
npx tgcloud webhook       # Verify webhook sync
```
