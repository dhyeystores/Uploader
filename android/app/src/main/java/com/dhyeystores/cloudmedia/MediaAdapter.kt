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
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MediaAdapter(
    private val onDownload: (MediaItem) -> Unit,
    private val onShareToInstagram: (MediaItem) -> Unit,
    private val onAutoUploadToInstagram: (MediaItem) -> Unit,
) : RecyclerView.Adapter<MediaAdapter.MediaViewHolder>() {

    private val items = mutableListOf<MediaItem>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val imageExecutor = Executors.newFixedThreadPool(3)
    private val bitmapCache = object : LruCache<String, Bitmap>(24) {}

    fun submitList(newItems: List<MediaItem>) {
        items.clear()
        items.addAll(newItems)
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): MediaViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_media, parent, false)
        return MediaViewHolder(view)
    }

    override fun onBindViewHolder(holder: MediaViewHolder, position: Int) {
        val item = items[position]
        val downloaded = MediaDownloader.isDownloaded(holder.itemView.context, item)
        holder.filename.text = item.filename
        holder.meta.text = listOf(item.sizeFormatted, item.mimeType, if (downloaded) "Saved locally" else "Cloud only")
            .filter { it.isNotBlank() }
            .joinToString(" • ")
        holder.url.text = item.url
        holder.typeBadge.text = when {
            item.mimeType.startsWith("video/") -> "VIDEO"
            item.mimeType.startsWith("image/") -> "IMAGE"
            else -> "FILE"
        }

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
        holder.downloadBtn.setOnClickListener { onDownload(item) }
        holder.shareIgBtn.setOnClickListener { onShareToInstagram(item) }
        holder.instagramBtn.setOnClickListener { onAutoUploadToInstagram(item) }
    }

    override fun getItemCount(): Int = items.size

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
        val filename: TextView = view.findViewById(R.id.itemFilename)
        val meta: TextView = view.findViewById(R.id.itemMeta)
        val url: TextView = view.findViewById(R.id.itemUrl)
        val downloadBtn: Button = view.findViewById(R.id.downloadBtn)
        val shareIgBtn: Button = view.findViewById(R.id.shareIgBtn)
        val instagramBtn: Button = view.findViewById(R.id.instagramBtn)
    }
}
