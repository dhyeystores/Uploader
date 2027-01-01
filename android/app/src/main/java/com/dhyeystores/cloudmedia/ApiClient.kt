package com.dhyeystores.cloudmedia

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class MediaItem(
    val id: String,
    val telegramUserId: Long,
    val username: String,
    val firstName: String,
    val url: String,
    val filename: String,
    val sizeFormatted: String,
    val mimeType: String,
    val likes: Int,
    val shares: Int,
    val createdAt: String,
)

data class MediaResponse(
    val targetUserId: Long,
    val hasPin: Boolean,
    val displayName: String,
    val age: Int,
    val autoCopyText: String,
    val uploadsCount: Int,
    val totalLikes: Int,
    val totalShares: Int,
    val items: List<MediaItem>,
)

data class FeedResponse(
    val items: List<MediaItem>,
    val hasMore: Boolean,
    val autoCopyText: String,
)

class PinRequiredException(val isInvalid: Boolean, message: String) : Exception(message)

object ApiClient {
    const val BASE_WEB_URL = "https://tg2ig.dhyey.cc"
    private const val MY_MEDIA_URL = "$BASE_WEB_URL/api/getMyMedia"
    private const val PUBLIC_FEED_URL = "$BASE_WEB_URL/api/getPublicFeed"
    private const val INTERACT_URL = "$BASE_WEB_URL/api/interact"
    private const val DELETE_MEDIA_URL = "$BASE_WEB_URL/api/deleteMedia"

    fun deleteMedia(mediaId: String, telegramUserId: Long, pin: String?) {
        val conn = (URL(DELETE_MEDIA_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(
                JSONObject().apply {
                    put("mediaId", mediaId)
                    put("telegramUserId", telegramUserId)
                    if (!pin.isNullOrBlank()) put("pin", pin)
                }.toString()
            )
        }
        val status = conn.responseCode
        if (status !in 200..299) {
            val body = BufferedReader(InputStreamReader(conn.errorStream, Charsets.UTF_8)).use { it.readText() }
            val json = JSONObject(body)
            throw IllegalStateException(json.optString("error", "Delete failed ($status)"))
        }
    }
    private const val PUBLISH_UPLOAD_URL = "$BASE_WEB_URL/api/publishUpload"
    private const val MEDIA_HOSTING_UPLOAD_URL = "https://media-hosting.dhyeyp254.workers.dev/api/upload"
    private const val MEDIA_HOSTING_API_KEY = "ct_dev_588398c191e82aa6e26f21175b365d48"

    fun uploadAndPublish(
        telegramUserId: Long,
        filename: String,
        mimeType: String,
        bytes: ByteArray,
        onProgress: (Int) -> Unit,
    ) {
        val boundary = "----CloudMedia${System.currentTimeMillis()}"
        val conn = (URL(MEDIA_HOSTING_UPLOAD_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20_000
            readTimeout = 60_000
            doOutput = true
            setChunkedStreamingMode(16 * 1024)
            setRequestProperty("X-API-Key", MEDIA_HOSTING_API_KEY)
            setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
        }

        val header = "--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$filename\"\r\nContent-Type: $mimeType\r\n\r\n".toByteArray(Charsets.UTF_8)
        val footer = "\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8)

        conn.outputStream.use { out ->
            out.write(header)
            var offset = 0
            val chunk = 16 * 1024
            while (offset < bytes.size) {
                val len = minOf(chunk, bytes.size - offset)
                out.write(bytes, offset, len)
                offset += len
                val pct = ((offset.toDouble() / bytes.size.coerceAtLeast(1)) * 90).toInt()
                onProgress(pct)
            }
            out.write(footer)
        }

        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val upBody = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        val upJson = JSONObject(upBody)
        if (status !in 200..299 || !upJson.optBoolean("success", false)) {
            throw IllegalStateException(upJson.optString("error", "Upload failed ($status)"))
        }
        onProgress(95)

        val pubConn = (URL(PUBLISH_UPLOAD_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(pubConn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(
                JSONObject().apply {
                    put("telegramUserId", telegramUserId)
                    put("url", upJson.getString("url"))
                    put("filename", upJson.optString("filename", filename))
                    put("sizeFormatted", upJson.optString("size_formatted", ""))
                    put("mimeType", upJson.optString("mime_type", mimeType))
                }.toString()
            )
        }
        if (pubConn.responseCode !in 200..299) {
            throw IllegalStateException("Publish failed (${pubConn.responseCode})")
        }
        onProgress(100)
    }

    fun fetchPublicFeed(limit: Int = 15, offset: Int = 0): FeedResponse {
        val conn = (URL(PUBLIC_FEED_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(
                JSONObject().apply {
                    put("limit", limit)
                    put("offset", offset)
                }.toString()
            )
        }
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        val json = JSONObject(body)
        if (status !in 200..299) {
            throw IllegalStateException(json.optString("error", "Request failed ($status)"))
        }
        val items = parseItems(json.optJSONArray("items") ?: JSONArray())
        val hasMore = json.optBoolean("hasMore", false)
        val autoCopyText = json.optString("autoCopyText", "")
        return FeedResponse(items, hasMore, autoCopyText)
    }

    fun updateProfile(telegramUserId: Long, displayName: String, age: Int) {
        val conn = (URL(PUBLISH_UPLOAD_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(
                JSONObject().apply {
                    put("kind", "profile")
                    put("telegramUserId", telegramUserId)
                    put("displayName", displayName)
                    put("age", age)
                }.toString()
            )
        }
        val status = conn.responseCode
        if (status !in 200..299) {
            val body = BufferedReader(InputStreamReader(conn.errorStream, Charsets.UTF_8)).use { it.readText() }
            val json = JSONObject(body)
            throw IllegalStateException(json.optString("error", "Profile update failed"))
        }
    }

    fun interact(mediaId: String, type: String): Pair<Int, Int> {
        val conn = (URL(INTERACT_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(
                JSONObject().apply {
                    put("mediaId", mediaId)
                    put("type", type)
                }.toString()
            )
        }
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        val json = JSONObject(body)
        if (status !in 200..299) {
            throw IllegalStateException(json.optString("error", "Interact failed ($status)"))
        }
        return json.optInt("likes", 0) to json.optInt("shares", 0)
    }

    fun fetchMedia(telegramUserId: Long, pin: String?): MediaResponse {
        val conn = (URL(MY_MEDIA_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }

        val payload = JSONObject().apply {
            put("telegramUserId", telegramUserId)
            if (!pin.isNullOrBlank()) {
                put("pin", pin)
            }
        }

        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(payload.toString())
        }

        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        val json = JSONObject(body)

        if (status !in 200..299) {
            val errMsg = json.optString("error", "Request failed ($status)")
            val code = json.optJSONObject("parameters")?.optString("code", "") ?: ""
            if (code == "PIN_REQUIRED" || errMsg.contains("PIN required")) {
                throw PinRequiredException(false, errMsg)
            }
            if (code == "INVALID_PIN" || errMsg.contains("Incorrect PIN")) {
                throw PinRequiredException(true, errMsg)
            }
            throw IllegalStateException(errMsg)
        }

        val items = parseItems(json.optJSONArray("items") ?: JSONArray())
        val stats = json.optJSONObject("stats")
        val userObj = json.optJSONObject("user")

        return MediaResponse(
            targetUserId = json.optLong("targetUserId", telegramUserId),
            hasPin = json.optBoolean("hasPin", false),
            displayName = userObj?.optString("displayName", "") ?: "",
            age = userObj?.optInt("age", 0) ?: 0,
            autoCopyText = json.optString("autoCopyText", ""),
            uploadsCount = stats?.optInt("uploads", items.size) ?: items.size,
            totalLikes = stats?.optInt("likes", 0) ?: 0,
            totalShares = stats?.optInt("shares", 0) ?: 0,
            items = items,
        )
    }

    private fun parseItems(itemsJson: JSONArray): List<MediaItem> = buildList {
        for (i in 0 until itemsJson.length()) {
            val obj = itemsJson.getJSONObject(i)
            add(
                MediaItem(
                    id = obj.optString("id", ""),
                    telegramUserId = obj.optLong("telegramUserId"),
                    username = obj.optString("username", ""),
                    firstName = obj.optString("firstName", ""),
                    url = obj.optString("url"),
                    filename = obj.optString("filename", "media"),
                    sizeFormatted = obj.optString("sizeFormatted", ""),
                    mimeType = obj.optString("mimeType", "application/octet-stream"),
                    likes = obj.optInt("likes", 0),
                    shares = obj.optInt("shares", 0),
                    createdAt = obj.optString("createdAt", ""),
                )
            )
        }
    }
}
