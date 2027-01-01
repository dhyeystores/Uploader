package com.dhyeystores.cloudmedia

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MediaAdapter(
    private val onLike: (MediaItem, Int) -> Unit,
    private val onShareWeb: (MediaItem, Int) -> Unit,
    private val onDownload: (MediaItem) -> Unit,
    private val onManualUpload: (MediaItem) -> Unit,
    private val onAutoUpload: (MediaItem) -> Unit,
    private val onOpenProfile: (Long) -> Unit,
    private val onDelete: (MediaItem, Int) -> Unit,
) : RecyclerView.Adapter<MediaAdapter.MediaViewHolder>() {

    private var currentUserId: Long = 0L

    fun setCurrentUserId(uid: Long) {
        currentUserId = uid
        notifyDataSetChanged()
    }

    fun removeAt(position: Int) {
        if (position in items.indices) {
            items.removeAt(position)
            notifyItemRemoved(position)
        }
    }

    private val items = mutableListOf<MediaItem>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val imageExecutor = Executors.newFixedThreadPool(3)
    private val bitmapCache = object : LruCache<String, Bitmap>(24) {}

    fun appendList(moreItems: List<MediaItem>) {
        val start = items.size
        items.addAll(moreItems)
        notifyItemRangeInserted(start, moreItems.size)
    }

    fun submitList(newItems: List<MediaItem>) {
        items.clear()
        items.addAll(newItems)
        notifyDataSetChanged()
    }

    fun updateCounts(position: Int, likes: Int, shares: Int) {
        if (position in items.indices) {
            items[position] = items[position].copy(likes = likes, shares = shares)
            notifyItemChanged(position)
        }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): MediaViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_media, parent, false)
        return MediaViewHolder(view)
    }

    override fun onBindViewHolder(holder: MediaViewHolder, position: Int) {
        val item = items[position]
        val downloaded = MediaDownloader.isDownloaded(holder.itemView.context, item)
        val uploaderLabel = when {
            item.username.isNotBlank() && item.username != "null" -> "@${item.username}"
            item.firstName.isNotBlank() && item.firstName != "null" -> item.firstName
            else -> "User ${item.telegramUserId}"
        }

        holder.uploader.text = uploaderLabel
        holder.uploader.setOnClickListener { onOpenProfile(item.telegramUserId) }
        holder.meta.text = listOf(item.sizeFormatted, if (downloaded) "Saved locally" else "")
            .filter { it.isNotBlank() }
            .joinToString(" • ")

        holder.typeBadge.text = when {
            item.mimeType.startsWith("video/") -> "REEL / VIDEO"
            item.mimeType.startsWith("image/") -> "PHOTO"
            else -> "FILE"
        }

        holder.likeBtn.text = "Like ${formatCount(item.likes)}"
        holder.shareWebBtn.text = "Share ${formatCount(item.shares)}"

        holder.preview.setImageDrawable(null)
        holder.preview.tag = item.url

        val cachedBitmap = bitmapCache.get(item.url)
        if (cachedBitmap != null) {
            holder.preview.setImageBitmap(cachedBitmap)
        } else if (item.mimeType.startsWith("image/")) {
            imageExecutor.execute {
                val bmp = loadImageThumbnail(item.url)
                if (bmp != null) {
                    bitmapCache.put(item.url, bmp)
                    mainHandler.post {
                        if (holder.preview.tag == item.url) {
                            holder.preview.setImageBitmap(bmp)
                        }
                    }
                }
            }
        } else if (item.mimeType.startsWith("video/") && downloaded) {
            val file = MediaDownloader.getCachedFile(holder.itemView.context, item)
            imageExecutor.execute {
                val bmp = extractVideoFrame(file.absolutePath)
                if (bmp != null) {
                    bitmapCache.put(item.url, bmp)
                    mainHandler.post {
                        if (holder.preview.tag == item.url) {
                            holder.preview.setImageBitmap(bmp)
                        }
                    }
                }
            }
        }

        holder.downloadBtn.text = if (downloaded) "Saved" else "Download"
        holder.likeBtn.setOnClickListener { onLike(item, holder.bindingAdapterPosition) }
        holder.shareWebBtn.setOnClickListener { onShareWeb(item, holder.bindingAdapterPosition) }
        holder.downloadBtn.setOnClickListener { onDownload(item) }
        holder.shareIgBtn.setOnClickListener { onManualUpload(item) }
        holder.instagramBtn.setOnClickListener { onAutoUpload(item) }

        val canDelete = currentUserId == 1123135015L || (currentUserId > 0L && currentUserId == item.telegramUserId)
        holder.deleteBtn.visibility = if (canDelete) View.VISIBLE else View.GONE
        holder.deleteBtn.setOnClickListener { onDelete(item, holder.bindingAdapterPosition) }

        preloadUpcoming(position)
    }

    private fun preloadUpcoming(position: Int) {
        for (i in (position + 1)..minOf(items.size - 1, position + 3)) {
            val next = items[i]
            if (next.mimeType.startsWith("image/") && bitmapCache.get(next.url) == null) {
                imageExecutor.execute {
                    if (bitmapCache.get(next.url) == null) {
                        loadImageThumbnail(next.url)?.let { bitmapCache.put(next.url, it) }
                    }
                }
            }
        }
    }

    override fun getItemCount(): Int = items.size

    private fun formatCount(n: Int): String {
        return when {
            n >= 1_000_000 -> String.format("%.1fM", n / 1_000_000.0)
            n >= 1_000 -> String.format("%.1fK", n / 1_000.0)
            else -> n.toString()
        }
    }

    private fun loadImageThumbnail(url: String): Bitmap? {
        return try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 15_000
            }
            val bytes = conn.inputStream.use { it.readBytes() }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sampleSize = 1
            while (bounds.outWidth / sampleSize > 720 || bounds.outHeight / sampleSize > 720) {
                sampleSize *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        } catch (_: Exception) {
            null
        }
    }

    private fun extractVideoFrame(path: String): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(path)
            retriever.getFrameAtTime(0)
        } catch (_: Exception) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {
            }
        }
    }

    class MediaViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val preview: ImageView = view.findViewById(R.id.itemPreview)
        val typeBadge: TextView = view.findViewById(R.id.itemTypeBadge)
        val uploader: TextView = view.findViewById(R.id.itemUploader)
        val meta: TextView = view.findViewById(R.id.itemMeta)
        val likeBtn: Button = view.findViewById(R.id.likeBtn)
        val shareWebBtn: Button = view.findViewById(R.id.shareWebBtn)
        val downloadBtn: Button = view.findViewById(R.id.downloadBtn)
        val shareIgBtn: Button = view.findViewById(R.id.shareIgBtn)
        val instagramBtn: Button = view.findViewById(R.id.instagramBtn)
        val deleteBtn: ImageButton = view.findViewById(R.id.deleteBtn)
    }
}
