package com.margelo.nitro.app.t3uikit

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.util.TypedValue
import android.widget.TextView
import com.margelo.nitro.navigation.AndroidNavigationChrome

/** Fork: a thread's name, set smaller and then on two lines before it is cut short. */
internal class FittingTitleView(context: Context) : TextView(context) {
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    if (MeasureSpec.getMode(widthMeasureSpec) != MeasureSpec.UNSPECIFIED) {
      val available = MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
      val oneLine = ONE_LINE_SIZES.firstOrNull { size ->
        setSize(size)
        paint.measureText(text, 0, text.length) <= available
      }
      if (oneLine == null) setSize(TWO_LINE_SIZE)
      val lines = if (oneLine == null) 2 else 1
      if (maxLines != lines) maxLines = lines
    }
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  private fun setSize(sp: Float) {
    val px = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, resources.displayMetrics)
    if (textSize != px) setTextSize(TypedValue.COMPLEX_UNIT_PX, px)
  }

  private companion object {
    val ONE_LINE_SIZES = floatArrayOf(20f, 18f, 16f)
    const val TWO_LINE_SIZE = 14f
  }
}

/** Fork: how much of the context window is left: a ring that empties around its percentage. */
internal class ContextRingDrawable(
  context: Context,
  private val left: Int,
  palette: AndroidNavigationChrome.Palette,
) : Drawable() {
  private val density = context.resources.displayMetrics.density
  private val color = when {
    left <= 10 -> if (palette.dark) 0xFFF87171.toInt() else 0xFFDC2626.toInt()
    left <= 25 -> if (palette.dark) 0xFFFBBF24.toInt() else 0xFFB45309.toInt()
    else -> palette.headerFg
  }
  private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = 2.5f * density
    strokeCap = Paint.Cap.ROUND
  }
  private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = this@ContextRingDrawable.color
    textAlign = Paint.Align.CENTER
    textSize = (if (left >= 100) 8f else 10.5f) * density
    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
  }

  override fun draw(canvas: Canvas) {
    val inset = ring.strokeWidth / 2
    val oval = RectF(bounds).apply { inset(inset, inset) }
    ring.color = (color and 0x00FFFFFF) or 0x33000000
    canvas.drawOval(oval, ring)
    ring.color = color
    if (left > 0) canvas.drawArc(oval, -90f, 360f * left.coerceAtMost(100) / 100, false, ring)
    val metrics = label.fontMetrics
    canvas.drawText("$left", oval.centerX(), oval.centerY() - (metrics.ascent + metrics.descent) / 2, label)
  }

  override fun getIntrinsicWidth() = (28 * density).toInt()

  override fun getIntrinsicHeight() = (28 * density).toInt()

  override fun setAlpha(alpha: Int) = Unit

  override fun setColorFilter(colorFilter: ColorFilter?) = Unit

  @Deprecated("Deprecated in Java")
  override fun getOpacity() = PixelFormat.TRANSLUCENT
}
