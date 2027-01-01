package com.dhyeystores.cloudmedia

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class MediaItem(
    val id: Long,
    val telegramUserId: Long,
    val url: String,
    val filename: String,
    val sizeFormatted: String,
    val mimeType: String,
    val createdAt: String,
)

data class MediaResponse(
    val targetUserId: Long,
    val hasPin: Boolean,
    val items: List<MediaItem>,
)

class PinRequiredException(val isInvalid: Boolean, message: String) : Exception(message)

object ApiClient {
    private const val MY_MEDIA_URL = "https://tg2ig-puce.vercel.app/api/getMyMedia"
    private const val PUBLIC_FEED_URL = "https://tg2ig-puce.vercel.app/api/getPublicFeed"

    fun fetchPublicFeed(limit: Int = 60): List<MediaItem> {
        val conn = (URL(PUBLIC_FEED_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 20_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(JSONObject().apply { put("limit", limit) }.toString())
        }
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val body = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        val json = JSONObject(body)
        if (status !in 200..299) {
            throw IllegalStateException(json.optString("error", "Request failed ($status)"))
        }
        return parseItems(json.optJSONArray("items") ?: JSONArray())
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

        return MediaResponse(
            targetUserId = json.optLong("targetUserId", telegramUserId),
            hasPin = json.optBoolean("hasPin", false),
            items = items,
        )
    }

    private fun parseItems(itemsJson: JSONArray): List<MediaItem> = buildList {
        for (i in 0 until itemsJson.length()) {
            val obj = itemsJson.getJSONObject(i)
            add(
                MediaItem(
                    id = obj.optLong("id"),
                    telegramUserId = obj.optLong("telegramUserId"),
                    url = obj.optString("url"),
                    filename = obj.optString("filename", "media"),
                    sizeFormatted = obj.optString("sizeFormatted", ""),
                    mimeType = obj.optString("mimeType", "application/octet-stream"),
                    createdAt = obj.optString("createdAt", ""),
                )
            )
        }
    }
}
