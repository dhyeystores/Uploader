package com.dhyeystores.cloudmedia

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences("cloud_media_prefs", MODE_PRIVATE) }

    private lateinit var statusText: TextView
    private lateinit var accessibilityBtn: Button
    private lateinit var telegramIdInput: EditText
    private lateinit var captionInput: EditText
    private lateinit var loadBtn: Button
    private lateinit var profileSettingsBtn: Button
    private lateinit var guideBtn: Button
    private lateinit var uploadBtn: Button
    private lateinit var headerContainer: View
    private lateinit var profileIdBar: View
    private lateinit var myMediaTabBtn: Button
    private lateinit var publicFeedTabBtn: Button
    private lateinit var reelsTabBtn: Button
    private lateinit var progressBar: ProgressBar
    private lateinit var adapter: MediaAdapter

    private var currentPin: String? = null
    private var autoCopyText: String = ""
    private var currentDisplayName: String = ""
    private var currentAge: Int = 0
    private var activeTab = "feed"
    private var feedOffset = 0
    private var feedHasMore = true
    private var isLoadingFeed = false

    companion object {
        private const val PIN_TTL_MS = 7L * 24L * 60L * 60L * 1000L
        private const val MAX_UPLOAD_BYTES = 20 * 1024 * 1024
    }

    private val pickMediaLauncher =
        registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
            if (uri != null) uploadSelectedMedia(uri)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        statusText = findViewById(R.id.statusText)
        accessibilityBtn = findViewById(R.id.accessibilityBtn)
        telegramIdInput = findViewById(R.id.telegramIdInput)
        captionInput = findViewById(R.id.captionInput)
        loadBtn = findViewById(R.id.loadBtn)
        profileSettingsBtn = findViewById(R.id.profileSettingsBtn)
        guideBtn = findViewById(R.id.guideBtn)
        uploadBtn = findViewById(R.id.uploadBtn)
        headerContainer = findViewById(R.id.headerContainer)
        profileIdBar = findViewById(R.id.profileIdBar)
        myMediaTabBtn = findViewById(R.id.myMediaTabBtn)
        publicFeedTabBtn = findViewById(R.id.publicFeedTabBtn)
        reelsTabBtn = findViewById(R.id.reelsTabBtn)
        progressBar = findViewById(R.id.progressBar)

        val recycler: RecyclerView = findViewById(R.id.mediaRecycler)
        val layoutManager = LinearLayoutManager(this)
        recycler.layoutManager = layoutManager
        recycler.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (dy > 12 && headerContainer.height > 0) {
                    headerContainer.animate().translationY(-headerContainer.height.toFloat()).setDuration(180).start()
                } else if (dy < -12) {
                    headerContainer.animate().translationY(0f).setDuration(180).start()
                }
                if ((activeTab == "feed" || activeTab == "reels") && feedHasMore && !isLoadingFeed) {
                    val lastVisible = layoutManager.findLastVisibleItemPosition()
                    if (lastVisible >= adapter.itemCount - 4) {
                        loadPublicFeed(reset = false)
                    }
                }
            }
        })
        adapter = MediaAdapter(
            onLike = { item, pos -> interactItem(item, pos, "like", shareAfter = false) },
            onShareWeb = { item, pos -> interactItem(item, pos, "share", shareAfter = true) },
            onDownload = { item -> downloadItem(item, shareMode = ShareMode.NONE) },
            onManualUpload = { item -> downloadItem(item, shareMode = ShareMode.MANUAL_SHARE) },
            onAutoUpload = { item -> downloadItem(item, shareMode = ShareMode.AUTO_UPLOAD) },
            onOpenProfile = { uid ->
                selectTab("profile")
                telegramIdInput.setText(uid.toString())
                currentPin = getSavedPin(uid)
                loadMedia()
            },
            onDelete = { item, pos -> deleteMediaItem(item, pos) }
        )
        recycler.adapter = adapter

        val savedId = prefs.getLong("telegram_user_id", 1123135015L)
        telegramIdInput.setText(savedId.toString())
        adapter.setCurrentUserId(savedId)

        loadBtn.setOnClickListener {
            selectTab("profile")
            currentPin = getSavedPin(telegramIdInput.text.toString().trim().toLongOrNull() ?: 0L)
            loadMedia()
        }

        myMediaTabBtn.setOnClickListener {
            selectTab("profile")
            loadMedia()
        }

        publicFeedTabBtn.setOnClickListener {
            selectTab("feed")
            loadPublicFeed(reset = true)
        }

        reelsTabBtn.setOnClickListener {
            selectTab("reels")
            loadPublicFeed(reset = true)
        }

        uploadBtn.setOnClickListener {
            pickMediaLauncher.launch("*/*")
        }

        profileSettingsBtn.setOnClickListener { openProfileSettingsDialog() }
        guideBtn.setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${ApiClient.BASE_WEB_URL}/guide")))
        }

        accessibilityBtn.setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        selectTab("feed")
        loadPublicFeed(reset = true)
    }

    override fun onResume() {
        super.onResume()
        val enabled = InstagramAccessibilityService.isEnabled(this)
        accessibilityBtn.text = if (enabled) "Accessibility: ON" else "Enable Accessibility"
    }

    private fun getSavedPin(userId: Long): String? {
        if (userId <= 0L) return null
        val pin = prefs.getString("pin_$userId", null) ?: return null
        val savedAt = prefs.getLong("pin_at_$userId", 0L)
        if (System.currentTimeMillis() - savedAt < PIN_TTL_MS) {
            return pin
        }
        prefs.edit().remove("pin_$userId").remove("pin_at_$userId").apply()
        return null
    }

    private fun savePinSession(userId: Long, pin: String) {
        prefs.edit()
            .putString("pin_$userId", pin)
            .putLong("pin_at_$userId", System.currentTimeMillis())
            .apply()
    }

    private fun clearPinSession(userId: Long) {
        prefs.edit().remove("pin_$userId").remove("pin_at_$userId").apply()
    }

    private fun selectTab(tab: String) {
        activeTab = tab
        headerContainer.animate().translationY(0f).setDuration(120).start()
        profileIdBar.visibility = if (tab == "profile") View.VISIBLE else View.GONE
        val activeColor = android.graphics.Color.parseColor("#A855F7")
        val mutedColor = android.graphics.Color.parseColor("#A1A1AA")
        publicFeedTabBtn.setTextColor(if (tab == "feed") activeColor else mutedColor)
        reelsTabBtn.setTextColor(if (tab == "reels") activeColor else mutedColor)
        myMediaTabBtn.setTextColor(if (tab == "profile") activeColor else mutedColor)
    }

    private fun loadPublicFeed(reset: Boolean = true) {
        if (isLoadingFeed || (!reset && !feedHasMore)) return
        isLoadingFeed = true
        if (reset) {
            feedOffset = 0
            feedHasMore = true
            progressBar.visibility = View.VISIBLE
            statusText.text = if (activeTab == "reels") "Loading reels..." else "Loading public feed..."
        }
        executor.execute {
            try {
                val res = ApiClient.fetchPublicFeed(limit = 15, offset = feedOffset)
                val items = res.items
                if (res.autoCopyText.isNotBlank()) autoCopyText = res.autoCopyText
                val filtered = if (activeTab == "reels") {
                    items.filter { it.mimeType.startsWith("video/") }.ifEmpty { items }
                } else {
                    items
                }
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    feedOffset += items.size
                    feedHasMore = res.hasMore
                    if (reset) adapter.submitList(filtered) else adapter.appendList(filtered)
                    statusText.text = if (activeTab == "reels") "Reels • ${adapter.itemCount} loaded" else "Public feed • ${adapter.itemCount} loaded"
                    isLoadingFeed = false
                }
            } catch (e: Exception) {
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    statusText.text = "Error: ${e.message}"
                    isLoadingFeed = false
                }
            }
        }
    }

    private fun loadMedia() {
        val userId = telegramIdInput.text.toString().trim().toLongOrNull()
        if (userId == null || userId <= 0L) {
            Toast.makeText(this, "Enter a valid Telegram User ID", Toast.LENGTH_SHORT).show()
            return
        }

        prefs.edit().putLong("telegram_user_id", userId).apply()
        adapter.setCurrentUserId(userId)
        progressBar.visibility = View.VISIBLE
        statusText.text = "Fetching media for ID $userId…"

        val pinToUse = currentPin ?: getSavedPin(userId)
        executor.execute {
            try {
                val res = ApiClient.fetchMedia(userId, pinToUse)
                if (res.autoCopyText.isNotBlank()) autoCopyText = res.autoCopyText
                currentDisplayName = res.displayName
                currentAge = res.age
                if (res.hasPin && !pinToUse.isNullOrBlank()) {
                    savePinSession(userId, pinToUse)
                }
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    val headerLabel = if (res.displayName.isNotBlank()) {
                        if (res.age > 0) "${res.displayName} (Age ${res.age})" else res.displayName
                    } else {
                        "ID ${res.targetUserId}"
                    }
                    statusText.text = "$headerLabel • Uploads: ${res.uploadsCount} • Likes: ${res.totalLikes} • Shares: ${res.totalShares}"
                    adapter.submitList(res.items)
                }
            } catch (e: PinRequiredException) {
                clearPinSession(userId)
                currentPin = null
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    statusText.text = "ID $userId is PIN protected"
                    promptForPin(e.isInvalid)
                }
            } catch (e: Exception) {
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    statusText.text = "Error: ${e.message}"
                }
            }
        }
    }

    private fun promptForPin(isInvalid: Boolean) {
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            hint = "4–8 digit PIN"
        }

        AlertDialog.Builder(this)
            .setTitle(if (isInvalid) "Incorrect PIN" else "Enter Security PIN")
            .setMessage("Enter the PIN set in your Telegram bot (/setpin):")
            .setView(input)
            .setPositiveButton("Unlock") { _, _ ->
                currentPin = input.text.toString().trim()
                loadMedia()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun uploadSelectedMedia(uri: Uri) {
        val userId = telegramIdInput.text.toString().trim().toLongOrNull() ?: 1123135015L
        progressBar.visibility = View.VISIBLE
        progressBar.isIndeterminate = false
        progressBar.progress = 0
        statusText.text = "Uploading to Public Feed…"

        executor.execute {
            try {
                val mimeType = contentResolver.getType(uri) ?: "application/octet-stream"
                val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IllegalStateException("Cannot read selected file.")
                if (bytes.size > MAX_UPLOAD_BYTES) {
                    throw IllegalStateException("File exceeds 20 MB limit.")
                }
                val ext = if (mimeType.startsWith("video/")) "mp4" else "jpg"
                val filename = "app_upload_${System.currentTimeMillis()}.$ext"
                ApiClient.uploadAndPublish(userId, filename, mimeType, bytes) { pct ->
                    runOnUiThread {
                        progressBar.progress = pct
                        statusText.text = "Uploading… $pct%"
                    }
                }
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    Toast.makeText(this, "Uploaded to Public Feed!", Toast.LENGTH_SHORT).show()
                    loadPublicFeed()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    statusText.text = "Upload error: ${e.message}"
                    Toast.makeText(this, "Upload failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun deleteMediaItem(item: MediaItem, position: Int) {
        val uid = telegramIdInput.text.toString().trim().toLongOrNull() ?: 0L
        val pin = currentPin ?: getSavedPin(uid)
        executor.execute {
            try {
                ApiClient.deleteMedia(item.id, uid, pin)
                runOnUiThread {
                    adapter.removeAt(position)
                    Toast.makeText(this, "Deleted from platform", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(this, e.message ?: "Delete failed", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private fun interactItem(item: MediaItem, position: Int, type: String, shareAfter: Boolean) {
        executor.execute {
            try {
                val (likes, shares) = ApiClient.interact(item.id, type)
                runOnUiThread {
                    adapter.updateCounts(position, likes, shares)
                    if (shareAfter) {
                        val shareLink = "${ApiClient.BASE_WEB_URL}/?uid=${item.telegramUserId}&media=${item.id}"
                        val sendIntent = Intent(Intent.ACTION_SEND).apply {
                            this.type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, shareLink)
                        }
                        startActivity(Intent.createChooser(sendIntent, "Share via"))
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(this, "Action failed: ${e.message}", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    private enum class ShareMode {
        NONE,
        MANUAL_SHARE,
        AUTO_UPLOAD,
    }

    private fun downloadItem(item: MediaItem, shareMode: ShareMode) {
        progressBar.visibility = View.VISIBLE
        statusText.text = "Preparing ${item.filename}…"

        executor.execute {
            try {
                val cached = MediaDownloader.getCachedFile(this, item)
                val shareUri = if (cached.exists() && cached.length() > 0) {
                    MediaDownloader.getShareUri(this, cached)
                } else {
                    MediaDownloader.downloadMedia(this, item)
                }
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    adapter.notifyDataSetChanged()
                    when (shareMode) {
                        ShareMode.NONE -> {
                            statusText.text = "Saved locally: ${item.filename}"
                            Toast.makeText(this, "Downloaded locally!", Toast.LENGTH_SHORT).show()
                        }
                        ShareMode.MANUAL_SHARE -> launchInstagramUpload(shareUri, item.mimeType, autoUpload = false)
                        ShareMode.AUTO_UPLOAD -> launchInstagramUpload(shareUri, item.mimeType, autoUpload = true)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    progressBar.visibility = View.GONE
                    statusText.text = "Download error: ${e.message}"
                    Toast.makeText(this, "Download failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun openProfileSettingsDialog() {
        val uid = telegramIdInput.text.toString().trim().toLongOrNull()
        if (uid == null || uid <= 0L) {
            Toast.makeText(this, "Enter a Telegram User ID first", Toast.LENGTH_SHORT).show()
            return
        }
        val layout = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding(48, 24, 48, 8)
        }
        val nameBox = EditText(this).apply {
            hint = "Display name"
            setText(currentDisplayName)
        }
        val ageBox = EditText(this).apply {
            hint = "Age (13+)"
            inputType = InputType.TYPE_CLASS_NUMBER
            if (currentAge > 0) setText(currentAge.toString())
        }
        layout.addView(nameBox)
        layout.addView(ageBox)

        AlertDialog.Builder(this)
            .setTitle("Profile Settings")
            .setView(layout)
            .setPositiveButton("Save") { _, _ ->
                val dName = nameBox.text.toString().trim()
                val ageVal = ageBox.text.toString().trim().toIntOrNull() ?: 0
                executor.execute {
                    try {
                        ApiClient.updateProfile(uid, dName, ageVal)
                        runOnUiThread {
                            Toast.makeText(this, "Profile updated", Toast.LENGTH_SHORT).show()
                            loadMedia()
                        }
                    } catch (e: Exception) {
                        runOnUiThread {
                            Toast.makeText(this, e.message ?: "Update failed", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun copyConfiguredText() {
        if (autoCopyText.isBlank()) return
        val cm = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
        cm.setPrimaryClip(android.content.ClipData.newPlainText("caption", autoCopyText))
    }

    private fun launchInstagramUpload(uri: Uri, mimeType: String, autoUpload: Boolean) {
        copyConfiguredText()
        if (autoUpload) {
            val isAccessibilityOn = InstagramAccessibilityService.isEnabled(this)
            if (isAccessibilityOn) {
                UploadState.arm(captionInput.text.toString())
                statusText.text = "Launching Instagram (Auto-Upload armed)…"
            } else {
                UploadState.disarm()
                statusText.text = "Launching Instagram (enable Accessibility for auto-upload)…"
                Toast.makeText(this, "Enable Accessibility for Auto-Upload", Toast.LENGTH_SHORT).show()
            }
        } else {
            UploadState.disarm()
            statusText.text = "Opening Instagram Share…"
        }

        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = if (mimeType.startsWith("video/") || mimeType.startsWith("image/")) mimeType else "*/*"
            putExtra(Intent.EXTRA_STREAM, uri)
            setPackage(InstagramAccessibilityService.INSTAGRAM_PACKAGE)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        val resolved = packageManager.queryIntentActivities(shareIntent, 0)
        if (autoUpload) {
            val feedTarget = resolved.firstOrNull { info ->
                val label = info.loadLabel(packageManager).toString()
                val name = info.activityInfo.name
                label.equals("Feed", ignoreCase = true) ||
                    (name.contains("ShareHandlerActivity", ignoreCase = true) &&
                        !name.contains("Story", ignoreCase = true) &&
                        !name.contains("Reel", ignoreCase = true) &&
                        !name.contains("Direct", ignoreCase = true))
            }
            if (feedTarget != null) {
                shareIntent.component = android.content.ComponentName(
                    feedTarget.activityInfo.packageName,
                    feedTarget.activityInfo.name
                )
            }
        }

        if (resolved.isNotEmpty() || shareIntent.resolveActivity(packageManager) != null) {
            startActivity(shareIntent)
        } else {
            UploadState.disarm()
            Toast.makeText(this, "Instagram app is not installed on this device.", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        executor.shutdown()
    }
}
