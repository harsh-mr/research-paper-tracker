package com.quantafeed.app

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.File

/**
 * Saves exported Quanta Feed workspace backups (.json) and BibTeX files (.bib)
 * cleanly to Downloads/QuantaFeed on Android 10+ (scoped storage, zero permissions),
 * with an Android Share fallback on older devices.
 */
object FileExportHelper {
    private const val MAX_EXPORT_BYTES = 10 * 1024 * 1024 // 10 MB safety cap

    fun saveBase64File(
        context: Context,
        rawFilename: String,
        mimeType: String,
        base64Data: String,
    ): Boolean {
        val safeName = sanitizeFilename(rawFilename)
        val cleanBase64 = base64Data.substringAfter("base64,", base64Data)
        val bytes = try {
            Base64.decode(cleanBase64, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            return false
        }
        if (bytes.isEmpty() || bytes.size > MAX_EXPORT_BYTES) return false

        val safeMime = mimeType.ifBlank { "application/octet-stream" }

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveViaMediaStore(context, safeName, safeMime, bytes)
        } else {
            saveToAppDownloadsOrShare(context, safeName, safeMime, bytes)
        }
    }

    private fun saveViaMediaStore(
        context: Context,
        filename: String,
        mimeType: String,
        bytes: ByteArray,
    ): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, filename)
            put(MediaStore.Downloads.MIME_TYPE, mimeType)
            put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/QuantaFeed")
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return false
        return try {
            resolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
                out.flush()
            } ?: return false
            val done = ContentValues().apply {
                put(MediaStore.Downloads.IS_PENDING, 0)
            }
            resolver.update(uri, done, null, null)
            true
        } catch (_: Exception) {
            resolver.delete(uri, null, null)
            false
        }
    }

    private fun saveToAppDownloadsOrShare(
        context: Context,
        filename: String,
        mimeType: String,
        bytes: ByteArray,
    ): Boolean {
        return try {
            val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
            val outFile = File(dir, filename)
            outFile.writeBytes(bytes)
            // Also offer text share for easy export on API 24-28 without WRITE_EXTERNAL_STORAGE
            if (mimeType.startsWith("text/") || mimeType.contains("json") || filename.endsWith(".bib")) {
                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_SUBJECT, filename)
                    putExtra(Intent.EXTRA_TEXT, bytes.toString(Charsets.UTF_8))
                }
                context.startActivity(
                    Intent.createChooser(shareIntent, filename)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun sanitizeFilename(raw: String): String {
        val base = raw.trim().substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .take(80)
        return if (base.isBlank() || base.startsWith(".")) "quanta-feed-export.txt" else base
    }
}
