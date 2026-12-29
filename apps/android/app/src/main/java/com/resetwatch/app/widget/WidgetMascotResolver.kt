package com.resetwatch.app.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.util.AtomicFile
import androidx.glance.ImageProvider
import com.resetwatch.app.R
import com.resetwatch.app.data.MascotPack
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.ResetTarget
import java.io.File
import java.io.IOException
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal object WidgetMascotResolver {
    private val avatarFileLock = Any()

    fun drawable(pack: MascotPack, target: ResetTarget, mood: Mood): Int = when (pack) {
        MascotPack.PACK1_CHIBI -> when (target) {
            ResetTarget.CODEX -> when (mood) {
                Mood.SPARKLE, Mood.HAPPY -> R.drawable.mascot_pack1_gpt_happy
                Mood.IDLE -> R.drawable.mascot_pack1_gpt_idle
                Mood.SLEEPY -> R.drawable.mascot_pack1_gpt_tired
            }
            ResetTarget.AGY -> when (mood) {
                Mood.SPARKLE -> R.drawable.mascot_pack1_agy_sparkle
                Mood.HAPPY -> R.drawable.mascot_pack1_agy_happy
                Mood.IDLE -> R.drawable.mascot_pack1_agy_idle
                Mood.SLEEPY -> R.drawable.mascot_pack1_agy_sleepy
            }
        }
        MascotPack.PACK2_PURPLE -> when (target) {
            ResetTarget.CODEX -> R.drawable.mascot_pack1_gpt_idle
            ResetTarget.AGY -> R.drawable.mascot_pack2_agy_idle
        }
        MascotPack.PACK3_ZIP -> when (target) {
            ResetTarget.CODEX -> R.drawable.mascot_pack3_gpt_idle
            ResetTarget.AGY -> R.drawable.mascot_pack3_agy_idle
        }
    }

    fun image(path: String?, pack: MascotPack, target: ResetTarget, mood: Mood): ImageProvider {
        val custom = path?.let(::readAvatar)
        if (custom == null) return ImageProvider(drawable(pack, target, mood))
        val scaled = Bitmap.createScaledBitmap(custom, 192, 192, true)
        if (scaled != custom) custom.recycle()
        return ImageProvider(scaled)
    }

    fun readAvatar(path: String): Bitmap? = synchronized(avatarFileLock) {
        try {
            AtomicFile(File(path)).openRead().use { BitmapFactory.decodeStream(it) }
        } catch (_: IOException) {
            null
        }
    }

    suspend fun saveAvatar(context: Context, target: ResetTarget, uri: Uri): String = withContext(Dispatchers.IO) {
        val bitmap = decodeSelection(context, uri)
        val square = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        try {
            val side = min(bitmap.width, bitmap.height)
            val x = (bitmap.width - side) / 2
            val y = (bitmap.height - side) / 2
            Canvas(square).drawBitmap(bitmap, Rect(x, y, x + side, y + side),
                Rect(0, 0, 256, 256), Paint(Paint.FILTER_BITMAP_FLAG))
            synchronized(avatarFileLock) {
                val file = AtomicFile(File(context.filesDir, "avatars/${target.name.lowercase()}.png"))
                val output = file.startWrite()
                try {
                    if (!square.compress(Bitmap.CompressFormat.PNG, 100, output)) throw IOException("PNG encoding failed")
                    file.finishWrite(output)
                } catch (error: Exception) {
                    file.failWrite(output)
                    throw error
                }
                file.baseFile.absolutePath
            }
        } finally {
            bitmap.recycle()
            square.recycle()
        }
    }

    private fun decodeSelection(context: Context, uri: Uri): Bitmap {
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val width = info.size.width
                val height = info.size.height
                val scale = (512.0 / max(width, height)).coerceAtMost(1.0)
                decoder.setTargetSize((width * scale).toInt().coerceAtLeast(1), (height * scale).toInt().coerceAtLeast(1))
            }
        }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
        if (options.outWidth <= 0 || options.outHeight <= 0) throw IOException("Invalid image")
        val edge = max(options.outWidth, options.outHeight)
        options.inSampleSize = Integer.highestOneBit((edge / 512).coerceAtLeast(1))
        options.inJustDecodeBounds = false
        return resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
            ?: throw IOException("Invalid image")
    }

}
