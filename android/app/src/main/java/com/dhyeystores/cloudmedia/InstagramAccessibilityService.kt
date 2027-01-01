package com.dhyeystores.cloudmedia

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Toast

class InstagramAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var lastActionAtMs: Long = 0L
    private var missedPolls: Int = 0
    private var pollingStarted = false

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (UploadState.isArmed() || UploadState.isInPostShareGrace()) {
                tryStep()
            }
            handler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        ensurePolling()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        ensurePolling()
        if (!UploadState.isArmed() && !UploadState.isInPostShareGrace()) return
        tryStep()
    }

    private fun ensurePolling() {
        if (!pollingStarted) {
            pollingStarted = true
            handler.removeCallbacks(pollRunnable)
            handler.postDelayed(pollRunnable, POLL_INTERVAL_MS)
        }
    }

    private fun tryStep() {
        val inGrace = UploadState.isInPostShareGrace()
        if (!UploadState.isArmed() && !inGrace) return

        val now = System.currentTimeMillis()
        if (now - lastActionAtMs < ACTION_DEBOUNCE_MS) return

        val roots = collectRoots()
        if (roots.isEmpty()) return

        val inInstagram = roots.any { it.packageName?.toString() == INSTAGRAM_PACKAGE }
        val inOwnApp = roots.all { it.packageName?.toString() == packageName }
        if (inOwnApp) return

        val allNodes = roots.flatMap { collectAllNodes(it) }
        Log.d(TAG, "tryStep inIG=$inInstagram nodes=${allNodes.size} step=${UploadState.stepCount} grace=$inGrace")

        // Post-share popup handler (e.g. "Share this post to Facebook too?" -> "Not now")
        if (inGrace) {
            val dismissNode = findMatchingNode(
                allNodes,
                exactLabels = listOf("Not now", "No, thanks", "Skip", "अभी नहीं", "Ahora no", "Agora não"),
                viewIds = emptyList()
            )
            if (dismissNode != null && tapNode(dismissNode)) {
                lastActionAtMs = now
                UploadState.disarm()
                scheduleReturnToApp(1500L)
            }
            return
        }

        // 0. If the system Share chooser is showing ("Feed" + "Once" / "Just once"), tap it.
        if (!inInstagram) {
            val onceBtn = findMatchingNode(
                allNodes,
                exactLabels = listOf("Once", "Just once"),
                viewIds = listOf("android:id/button_once")
            )
            val feedItem = findMatchingNode(
                allNodes,
                exactLabels = listOf("Feed"),
                viewIds = emptyList()
            )
            if (onceBtn != null && tapNode(onceBtn)) {
                lastActionAtMs = now
                return
            }
            if (feedItem != null && tapNode(feedItem)) {
                lastActionAtMs = now
                return
            }
            return
        }

        // 1. Final Share screen: check Share BEFORE any picker!
        val shareNode = findMatchingNode(
            allNodes,
            exactLabels = listOf("Share", "Post", "शेयर करें", "Compartir", "Compartilhar", "Partager"),
            viewIds = listOf(
                "com.instagram.android:id/share_footer_button",
                "com.instagram.android:id/share_button",
                "com.instagram.android:id/share_story_button"
            )
        )
        if (shareNode != null) {
            if (UploadState.caption.isNotEmpty() && !UploadState.captionFilled) {
                val captionBox = allNodes.firstOrNull {
                    it.className?.toString() == "android.widget.EditText"
                }
                if (captionBox != null) {
                    val args = Bundle().apply {
                        putCharSequence(
                            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                            UploadState.caption
                        )
                    }
                    captionBox.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                    UploadState.captionFilled = true
                    lastActionAtMs = now
                    return
                }
            }

            Log.d(TAG, "Tapping Share node: ${shareNode.viewIdResourceName}")
            if (tapNode(shareNode)) {
                lastActionAtMs = now
                UploadState.enterPostShareGrace(5000L)
                scheduleReturnToApp(4500L)
            }
            return
        }

        // 2. If Instagram opened an internal destination picker ("Feed", "Post to Feed"), pick "Feed".
        val feedPicker = findMatchingNode(
            allNodes.filter { it.viewIdResourceName != "com.instagram.android:id/action_bar_textview_title" },
            exactLabels = listOf("Feed", "Post to Feed"),
            viewIds = emptyList()
        )
        if (feedPicker != null && tapNode(feedPicker)) {
            lastActionAtMs = now
            return
        }

        // 3. Intermediate crop / filter / edit screens: tap Next / Continue / Done / OK.
        val nextNode = findMatchingNode(
            allNodes,
            exactLabels = listOf("Next", "Continue", "Done", "OK", "आगे", "Siguiente", "Avançar", "Suivant"),
            viewIds = listOf(
                "com.instagram.android:id/next_button_imageview",
                "com.instagram.android:id/next_button_textview",
                "com.instagram.android:id/button_next",
                "com.instagram.android:id/next_button",
                "com.instagram.android:id/creation_next_button",
                "com.instagram.android:id/save"
            )
        )
        if (nextNode != null && tapNode(nextNode)) {
            missedPolls = 0
            UploadState.stepCount++
            lastActionAtMs = now
            return
        }

        missedPolls++
        if (missedPolls >= 2) {
            missedPolls = 0
            val dm = resources.displayMetrics
            if (UploadState.stepCount == 0) {
                // Screen 1: bottom-right "Next" pill
                if (tapPoint(dm.widthPixels * 0.88f, dm.heightPixels * 0.945f)) {
                    UploadState.stepCount = 1
                    lastActionAtMs = now
                }
            } else {
                // Screen 2: bottom full-width "Share" button -> watch for popups & return to app
                if (tapPoint(dm.widthPixels * 0.50f, dm.heightPixels * 0.95f)) {
                    lastActionAtMs = now
                    UploadState.enterPostShareGrace(5000L)
                    scheduleReturnToApp(4500L)
                }
            }
        }
    }

    private val returnRunnable = Runnable {
        UploadState.disarm()
        Toast.makeText(
            applicationContext,
            "Auto-uploaded to Instagram!",
            Toast.LENGTH_SHORT
        ).show()
        val backIntent = Intent(
            applicationContext,
            MainActivity::class.java
        ).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
        }
        startActivity(backIntent)
    }

    private fun scheduleReturnToApp(delayMs: Long) {
        handler.removeCallbacks(returnRunnable)
        handler.postDelayed(returnRunnable, delayMs)
    }

    private fun tapPoint(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 80L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    override fun onInterrupt() {
        UploadState.disarm()
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacks(pollRunnable)
    }

    private fun collectRoots(): List<AccessibilityNodeInfo> {
        val list = ArrayList<AccessibilityNodeInfo>()
        try {
            windows?.forEach { w -> w.root?.let { list.add(it) } }
        } catch (_: Exception) {
        }
        rootInActiveWindow?.let { active ->
            if (list.none { it == active }) list.add(active)
        }
        return list
    }

    private fun collectAllNodes(root: AccessibilityNodeInfo): List<AccessibilityNodeInfo> {
        val result = ArrayList<AccessibilityNodeInfo>(128)
        val stack = ArrayDeque<AccessibilityNodeInfo>()
        stack.addLast(root)
        while (stack.isNotEmpty()) {
            val node = stack.removeLast()
            result.add(node)
            for (i in node.childCount - 1 downTo 0) {
                node.getChild(i)?.let { stack.addLast(it) }
            }
        }
        return result
    }

    private fun findMatchingNode(
        nodes: List<AccessibilityNodeInfo>,
        exactLabels: List<String>,
        viewIds: List<String>
    ): AccessibilityNodeInfo? {
        val rect = Rect()
        for (id in viewIds) {
            val byId = nodes.firstOrNull { node ->
                node.viewIdResourceName == id &&
                    run { node.getBoundsInScreen(rect); !rect.isEmpty && rect.width() > 0 && rect.height() > 0 }
            }
            if (byId != null) return byId
        }
        for (label in exactLabels) {
            val byText = nodes.firstOrNull { node ->
                val text = node.text?.toString()?.trim() ?: ""
                val desc = node.contentDescription?.toString()?.trim() ?: ""
                val matches = text.equals(label, ignoreCase = true) ||
                    desc.equals(label, ignoreCase = true) ||
                    text.startsWith("$label ", ignoreCase = true) ||
                    desc.startsWith("$label ", ignoreCase = true)
                if (!matches) return@firstOrNull false
                node.getBoundsInScreen(rect)
                !rect.isEmpty && rect.width() > 0 && rect.height() > 0
            }
            if (byText != null) return byText
        }
        return null
    }

    private fun tapNode(node: AccessibilityNodeInfo): Boolean {
        if (node.viewIdResourceName == "com.instagram.android:id/share_footer_button" &&
            node.isClickable && node.isEnabled &&
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        ) {
            return true
        }

        val rect = Rect()
        node.getBoundsInScreen(rect)
        if (!rect.isEmpty && rect.centerX() > 0 && rect.centerY() > 0) {
            val path = Path().apply {
                moveTo(rect.exactCenterX(), rect.exactCenterY())
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0L, 80L))
                .build()
            if (dispatchGesture(gesture, null, null)) {
                return true
            }
        }

        var current: AccessibilityNodeInfo? = node
        while (current != null) {
            if (current.isClickable && current.isEnabled) {
                if (current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true
                }
            }
            current = current.parent
        }
        return false
    }

    companion object {
        private const val TAG = "CloudMediaA11y"
        const val INSTAGRAM_PACKAGE = "com.instagram.android"
        private const val ACTION_DEBOUNCE_MS = 1200L
        private const val POLL_INTERVAL_MS = 900L

        fun isEnabled(context: Context): Boolean {
            val expected = ComponentName(context, InstagramAccessibilityService::class.java)
            val enabled = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            return enabled.split(':').any {
                ComponentName.unflattenFromString(it) == expected
            }
        }
    }
}
