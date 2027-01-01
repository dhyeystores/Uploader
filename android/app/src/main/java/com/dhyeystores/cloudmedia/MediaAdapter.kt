package com.dhyeystores.cloudmedia

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

class MediaAdapter(
    private val onDownload: (MediaItem) -> Unit,
    private val onUploadToInstagram: (MediaItem) -> Unit,
) : RecyclerView.Adapter<MediaAdapter.MediaViewHolder>() {

    private val items = mutableListOf<MediaItem>()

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
        holder.downloadBtn.text = if (downloaded) "Downloaded" else "Download"
        holder.downloadBtn.setOnClickListener { onDownload(item) }
        holder.instagramBtn.setOnClickListener { onUploadToInstagram(item) }
    }

    override fun getItemCount(): Int = items.size

    class MediaViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val filename: TextView = view.findViewById(R.id.itemFilename)
        val meta: TextView = view.findViewById(R.id.itemMeta)
        val url: TextView = view.findViewById(R.id.itemUrl)
        val downloadBtn: Button = view.findViewById(R.id.downloadBtn)
        val instagramBtn: Button = view.findViewById(R.id.instagramBtn)
    }
}
