package com.dhyeystores.cloudmedia

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

object MediaDownloader {
    fun getCachedFile(context: Context, item: MediaItem): File {
        val dir = File(context.cacheDir, "cloud_media").apply { mkdirs() }
        val safeName = item.filename.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return File(dir, "${item.id}_$safeName")
    }

    fun isDownloaded(context: Context, item: MediaItem): Boolean {
        val file = getCachedFile(context, item)
        return file.exists() && file.length() > 0
    }

    fun getShareUri(context: Context, file: File): Uri {
        return FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
    }

    fun downloadMedia(context: Context, item: MediaItem): Uri {
        val targetFile = getCachedFile(context, item)
        val conn = (URL(item.url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 60_000
            instanceFollowRedirects = true
        }

        if (conn.responseCode !in 200..299) {
            throw IllegalStateException("Download failed (${conn.responseCode})")
        }

        conn.inputStream.use { input ->
            FileOutputStream(targetFile).use { output ->
                input.copyTo(output)
            }
        }

        saveCopyToGallery(context, targetFile, item.mimeType, item.filename)
        return getShareUri(context, targetFile)
    }

    private fun saveCopyToGallery(
        context: Context,
        file: File,
        mimeType: String,
        displayName: String
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val isVideo = mimeType.startsWith("video/")
        val isImage = mimeType.startsWith("image/")
        if (!isVideo && !isImage) return

        val collection = if (isVideo) {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }
        val relativePath = if (isVideo) {
            "${Environment.DIRECTORY_MOVIES}/CloudMedia"
        } else {
            "${Environment.DIRECTORY_PICTURES}/CloudMedia"
        }

        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
            put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
            put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
        }

        val resolver = context.contentResolver
        val uri = resolver.insert(collection, values) ?: return
        resolver.openOutputStream(uri)?.use { out ->
            file.inputStream().use { input -> input.copyTo(out) }
        }
    }
}
