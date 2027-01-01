package com.dhyeystores.cloudmedia

object UploadState {
    private const val TIMEOUT_MS = 90_000L

    @Volatile
    private var armedAtMs: Long = 0L

    @Volatile
    private var postShareUntilMs: Long = 0L

    @Volatile
    var caption: String = ""
        private set

    @Volatile
    var captionFilled: Boolean = false

    @Volatile
    var stepCount: Int = 0

    fun arm(captionText: String) {
        caption = captionText.trim()
        captionFilled = false
        stepCount = 0
        postShareUntilMs = 0L
        armedAtMs = System.currentTimeMillis()
    }

    fun enterPostShareGrace(durationMs: Long = 5000L) {
        armedAtMs = 0L
        postShareUntilMs = System.currentTimeMillis() + durationMs
    }

    fun disarm() {
        armedAtMs = 0L
        postShareUntilMs = 0L
        caption = ""
        captionFilled = false
        stepCount = 0
    }

    fun isArmed(): Boolean {
        val elapsed = System.currentTimeMillis() - armedAtMs
        if (armedAtMs == 0L || elapsed > TIMEOUT_MS) {
            armedAtMs = 0L
            return false
        }
        return true
    }

    fun isInPostShareGrace(): Boolean {
        if (postShareUntilMs == 0L) return false
        if (System.currentTimeMillis() > postShareUntilMs) {
            postShareUntilMs = 0L
            return false
        }
        return true
    }
}
