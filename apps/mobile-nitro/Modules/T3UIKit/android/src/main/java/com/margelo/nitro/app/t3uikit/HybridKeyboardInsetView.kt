package com.margelo.nitro.app.t3uikit

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import com.margelo.nitro.navigation.AndroidNavigationChrome
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.EndAnchoredList
import com.margelo.nitro.renderer.HybridListView
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import kotlin.math.max
import kotlin.math.roundToInt

class HybridKeyboardInsetView
private constructor(
  private val host: KeyboardInsetHostView,
  override val nativeState: ViewState,
) : HybridKeyboardInsetViewSpec(), NativeView, ViewOperations by nativeState {
  override var anchorsToEnd: Boolean
    get() = host.anchorsToEnd
    set(value) {
      host.anchorsToEnd = value
    }

  override var contentRise: Double
    get() = host.contentRise.toDouble()
    set(value) {
      host.contentRise = value.toFloat()
    }

  init {
    nativeState.bind(this)
  }

  companion object : HybridKeyboardInsetViewSpec.Companion {
    override fun constructor(): HybridKeyboardInsetView {
      val host = KeyboardInsetHostView(AndroidHost.context)
      return HybridKeyboardInsetView(host, ViewState(host))
    }
  }
}

private class KeyboardInsetHostView(context: Context) : NitroViewGroup(context) {
  private val density = context.resources.displayMetrics.density
  private val scrollToEndSizePx = (40 * density).roundToInt()
  private val scrollToEndThresholdPx = (320 * density).roundToInt()
  private val scrollToEndMarginPx = (16 * density).roundToInt()
  private val scrollToEndButton = makeScrollToEndButton(context)
  private var scrollToEndShown = false
  // Fork: the chat fades out behind the button, which would otherwise cover the ends of messages.
  private val bandPaint = Paint()
  private val bandGapPx = (8 * density).roundToInt()
  private val bandFadePx = (16 * density).roundToInt()
  private var bandColor: Int? = null
  private var bandTop = -1
  private var bandBottom = 0
  private var listChild: View? = null
  private val chromeListener: () -> Unit = { styleScrollToEndButton() }

  private var imeWindowPx = 0
  private var navWindowPx = 0
  // How far the riding children currently lift for the keyboard.
  private var imeBottomPx = 0
  private var boundList: EndAnchoredList? = null

  var anchorsToEnd: Boolean = false
    set(value) {
      if (field == value) return
      field = value
      boundList?.anchorsToEnd = value
      if (!value) setScrollToEndVisible(false)
      applyInsetsToChildren()
    }

  var contentRise: Float = 0f
    set(value) {
      if (field == value) return
      field = value
      applyInsetsToChildren()
    }

  init {
    styleScrollToEndButton()
    addView(scrollToEndButton)
    // The band shares the button's opacity and is drawn here, not by the button.
    scrollToEndButton.animate().setUpdateListener { invalidate() }
    scrollToEndButton.setOnClickListener {
      boundList?.scrollToEnd(animated = true)
    }

    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
      updateIme(insets)
      insets
    }

    ViewCompat.setWindowInsetsAnimationCallback(
      this,
      object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
        override fun onProgress(
          insets: WindowInsetsCompat,
          runningAnimations: MutableList<WindowInsetsAnimationCompat>,
        ): WindowInsetsCompat {
          updateIme(insets)
          return insets
        }
      },
    )
  }

  private fun makeScrollToEndButton(context: Context): ImageButton =
    ImageButton(context).apply {
      scaleType = ImageView.ScaleType.CENTER_INSIDE
      elevation = 6f * density
      alpha = 0f
      visibility = View.GONE
      contentDescription = "Scroll to bottom"
    }

  // Fork: follows the app's theme, which can differ from the phone's and change while this shows.
  private fun styleScrollToEndButton() {
    val isDark = AndroidNavigationChrome.paletteFor(context).dark
    scrollToEndButton.background = GradientDrawable().apply {
      shape = GradientDrawable.OVAL
      setColor(if (isDark) 0xFF1F1F23.toInt() else 0xFFFFFFFF.toInt())
      setStroke((1 * density).roundToInt().coerceAtLeast(1), if (isDark) 0xFF3F3F46.toInt() else 0xFFE4E4E7.toInt())
    }
    val iconRes = context.resources.getIdentifier("ic_t3_arrow_down", "drawable", context.packageName)
    if (iconRes != 0) {
      val drawable = context.resources.getDrawable(iconRes, context.theme)?.mutate()
      drawable?.setTint(if (isDark) 0xFFFAFAFA.toInt() else 0xFF18181B.toInt())
      scrollToEndButton.setImageDrawable(drawable)
    }
    invalidate()
  }

  override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean {
    val more = super.drawChild(canvas, child, drawingTime)
    if (child === listChild) drawScrollToEndBand(canvas)
    return more
  }

  private fun drawScrollToEndBand(canvas: Canvas) {
    val opacity = scrollToEndButton.alpha
    if (scrollToEndButton.visibility != View.VISIBLE || opacity <= 0f || bandBottom <= 0) return
    val top = scrollToEndButton.top - bandGapPx - bandFadePx
    val color =
      (background as? GradientDrawable)?.color?.defaultColor
        ?: AndroidNavigationChrome.paletteFor(context).screenBg
    if (color != bandColor || top != bandTop) {
      bandColor = color
      bandTop = top
      // Clamps to the solid color below the fade.
      bandPaint.shader = LinearGradient(
        0f, top.toFloat(), 0f, (top + bandFadePx).toFloat(),
        color and 0x00FFFFFF, color, Shader.TileMode.CLAMP,
      )
    }
    bandPaint.alpha = (opacity * 255).roundToInt()
    canvas.drawRect(0f, top.toFloat(), width.toFloat(), bandBottom.toFloat(), bandPaint)
  }

  private fun setScrollToEndVisible(show: Boolean) {
    if (scrollToEndShown == show) return
    scrollToEndShown = show
    scrollToEndButton.animate().cancel()
    if (show) {
      scrollToEndButton.visibility = View.VISIBLE
      scrollToEndButton.animate().alpha(1f).setDuration(150).start()
    } else {
      scrollToEndButton.animate().alpha(0f).setDuration(120).withEndAction {
        if (!scrollToEndShown) scrollToEndButton.visibility = View.GONE
        invalidate()
      }.start()
    }
  }

  private fun updateIme(insets: WindowInsetsCompat) {
    val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
    val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
    if (imeWindowPx == ime && navWindowPx == nav) return
    imeWindowPx = ime
    navWindowPx = nav
    applyInsetsToChildren()
  }

  private fun isRiding(child: View): Boolean {
    if (child === scrollToEndButton || child is HybridListView.ListViewShell) return false
    val childHeight = child.height.takeIf { it > 0 } ?: child.measuredHeight
    return height > 0 && childHeight > 0 && childHeight < height - (48 * density).roundToInt()
  }

  // The riding children lift together just far enough to keep the lowest 8 dp above the keyboard.
  // Resting at the navigation inset plus 8 dp that is the keyboard's overlap past the navigation
  // bar; a composer resting lower, beside an expanded split's sidebar tab bar, travels further.
  private fun keyboardLiftPx(): Int {
    if (imeWindowPx <= navWindowPx) return 0
    var lowestGap = -1
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (!isRiding(child)) continue
      val gap = height - child.bottom
      if (lowestGap < 0 || gap < lowestGap) lowestGap = gap
    }
    if (lowestGap < 0) return imeWindowPx - navWindowPx
    val location = IntArray(2)
    getLocationInWindow(location)
    val belowView = (rootView.height - location[1] - height).coerceAtLeast(0)
    return (imeWindowPx - belowView - lowestGap + (8 * density).roundToInt()).coerceAtLeast(0)
  }

  private fun findListChild(): View? {
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child is HybridListView.ListViewShell) return child
      if (child is ViewGroup && findEndAnchoredList(child) != null) return child
    }
    return null
  }

  private fun findEndAnchoredList(root: ViewGroup): EndAnchoredList? {
    for (i in 0 until root.childCount) {
      val child = root.getChildAt(i)
      if (child === scrollToEndButton) continue
      if (child is HybridListView.ListViewShell) {
        return child.endAnchoredList
      }
      if (child is ViewGroup) {
        val found = findEndAnchoredList(child)
        if (found != null) return found
      }
    }
    return null
  }

  private fun syncBoundList() {
    val found = findEndAnchoredList(this)
    listChild = findListChild()
    if (found !== boundList) {
      boundList?.setOnScrollDistanceFromEndChanged(null)
      boundList = found
      if (found != null) {
        found.anchorsToEnd = anchorsToEnd
        found.setOnScrollDistanceFromEndChanged { distPx ->
          setScrollToEndVisible(anchorsToEnd && distPx > scrollToEndThresholdPx)
        }
      }
    }
  }

  private fun applyInsetsToChildren() {
    syncBoundList()
    imeBottomPx = keyboardLiftPx()
    val translation = -imeBottomPx.toFloat()

    var coveredPx = 0
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (isRiding(child)) {
        child.translationY = translation
        coveredPx = max(coveredPx, height - child.top + imeBottomPx)
      }
    }
    // Content placed part-way down keeps that place in the space the composer and keyboard leave.
    val rise = -coveredPx * contentRise
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child === scrollToEndButton || child is HybridListView.ListViewShell) continue
      val childHeight = child.height.takeIf { it > 0 } ?: child.measuredHeight
      if (height > 0 && childHeight >= height - (48 * density).roundToInt()) {
        child.translationY = rise
      }
    }

    // The list runs under the composer to the bottom edge, so its padding starts at the composer's
    // top edge. The composer's height alone leaves out the navigation inset it rests above.
    val listBottom = max(coveredPx, imeBottomPx)
    boundList?.setExtraBottomPaddingPx(listBottom)

    positionScrollToEndButton(listBottom)
  }

  private fun positionScrollToEndButton(listBottom: Int) {
    if (width <= 0 || height <= 0) return
    val left = width - scrollToEndSizePx - scrollToEndMarginPx
    val bottomClearance = listBottom + (12 * density).roundToInt()
    val top = (height - bottomClearance - scrollToEndSizePx).coerceAtLeast(0)
    scrollToEndButton.measure(
      MeasureSpec.makeMeasureSpec(scrollToEndSizePx, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(scrollToEndSizePx, MeasureSpec.EXACTLY),
    )
    scrollToEndButton.layout(left, top, left + scrollToEndSizePx, top + scrollToEndSizePx)
    bandBottom = height - listBottom
    if (scrollToEndShown) invalidate()
    if (indexOfChild(scrollToEndButton) != childCount - 1) {
      scrollToEndButton.bringToFront()
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    AndroidNavigationChrome.addListener(chromeListener)
    styleScrollToEndButton()
    ViewCompat.requestApplyInsets(this)
    post { applyInsetsToChildren() }
  }

  override fun onDetachedFromWindow() {
    AndroidNavigationChrome.removeListener(chromeListener)
    super.onDetachedFromWindow()
  }

  override fun onViewAdded(child: View?) {
    super.onViewAdded(child)
    if (child !== scrollToEndButton) {
      post { applyInsetsToChildren() }
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val state = tag as? ViewState
    val desiredWidth = state?.layoutFrame?.width ?: 0.0
    val desiredHeight = state?.layoutFrame?.height ?: 0.0
    val w =
      if (MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.UNSPECIFIED)
        (desiredWidth * density).roundToInt()
      else MeasureSpec.getSize(widthMeasureSpec)
    val h =
      if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED)
        (desiredHeight * density).roundToInt()
      else MeasureSpec.getSize(heightMeasureSpec)
    setMeasuredDimension(w, h)
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      if (child === scrollToEndButton) {
        child.measure(
          MeasureSpec.makeMeasureSpec(scrollToEndSizePx, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(scrollToEndSizePx, MeasureSpec.EXACTLY),
        )
        continue
      }
      val childState = child.tag as? ViewState ?: continue
      val pixelWidth = (childState.layoutFrame.width * childState.density).roundToInt().coerceAtLeast(0)
      val pixelHeight = (childState.layoutFrame.height * childState.density).roundToInt().coerceAtLeast(0)
      child.measure(
        MeasureSpec.makeMeasureSpec(pixelWidth, MeasureSpec.EXACTLY),
        MeasureSpec.makeMeasureSpec(pixelHeight, MeasureSpec.EXACTLY),
      )
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (index in 0 until childCount) {
      val child = getChildAt(index)
      if (child === scrollToEndButton) continue
      val childState = child.tag as? ViewState ?: continue
      val x = (childState.layoutFrame.x * childState.density).roundToInt()
      val y = (childState.layoutFrame.y * childState.density).roundToInt()
      child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
    }
    applyInsetsToChildren()
  }
}
