package com.margelo.nitro.app.t3uikit

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Rect
import android.view.GestureDetector
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.animation.DecelerateInterpolator
import androidx.core.view.ViewCompat
import androidx.dynamicanimation.animation.FloatValueHolder
import androidx.dynamicanimation.animation.SpringAnimation
import androidx.dynamicanimation.animation.SpringForce
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

class HybridFloatingPlayerView
private constructor(
  private val host: FloatingPlayerHostView,
  override val nativeState: ViewState,
) : HybridFloatingPlayerViewSpec(), NativeView, ViewOperations by nativeState {
  override var topInset: Double = 0.0
    set(value) {
      field = value
      host.topInsetDp = value.toFloat()
    }

  override var leftInset: Double = 0.0
    set(value) {
      field = value
      host.leftInsetDp = value.toFloat()
    }

  override var rightInset: Double = 0.0
    set(value) {
      field = value
      host.rightInsetDp = value.toFloat()
    }

  override var rimColor: String = ""
    set(value) {
      field = value
      host.setRimColor(parseCssColor(value) ?: 0)
    }

  override fun setOnOpen(listener: Callback<() -> Unit>?) {
    host.onOpen = listener?.let { { it.callAndForget() } }
  }

  override fun setOnClose(listener: Callback<() -> Unit>?) {
    host.onClose = listener?.let { { it.callAndForget() } }
  }

  init {
    nativeState.bind(this)
  }

  companion object : HybridFloatingPlayerViewSpec.Companion {
    override fun constructor(): HybridFloatingPlayerView {
      val host = FloatingPlayerHostView(AndroidHost.context)
      return HybridFloatingPlayerView(host, ViewState(host))
    }
  }
}

/** Where the window rests: kept while the app runs, so the next window opens where the last one was. */
private object FloatingPlayerPlace {
  var onRight = true
  /** From 0 at the top of the free space to 1 at its bottom. */
  var height = 0f
  var scale = 0f
}

internal class FloatingPlayerHostView(context: Context) : NitroViewGroup(context) {
  private val density = resources.displayMetrics.density
  private fun dp(value: Float) = value * density

  private val margin = dp(12f)
  private val gap = dp(8f)
  private val cornerRadius = dp(16f)
  private val closeInset = dp(2f)
  private val peek = dp(28f)
  private val targetRadius = dp(28f)
  private val targetReach = dp(72f)
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop

  var topInsetDp = 0f
    set(value) {
      if (field == value) return
      field = value
      settle()
    }
  var leftInsetDp = 0f
    set(value) {
      if (field == value) return
      field = value
      settle()
    }
  var rightInsetDp = 0f
    set(value) {
      if (field == value) return
      field = value
      settle()
    }

  /** What the message box and the keyboard cover at the bottom; the keyboard inset view sets it. */
  var bottomClearancePx = 0
    set(value) {
      if (field == value) return
      field = value
      settle()
    }

  var onOpen: (() -> Unit)? = null
  var onClose: (() -> Unit)? = null

  private val content: View? get() = getChildAt(0)
  private val closeButton: View? get() = getChildAt(1)

  // The window as drawn: its center in this view, its size against the content's, and its tilt.
  private val centerX = Axis(1f)
  private val centerY = Axis(1f)
  private val scale = Axis(0.002f)
  private val tilt = Axis(0.1f)
  private val axes = listOf(centerX, centerY, scale, tilt)

  private var placed = false
  private var tucked = false
  private var closing = false

  private var held = false
  private var moving = false
  private var startX = 0f
  private var startY = 0f
  private var lastX = 0f
  private var lastY = 0f
  private var lastSpan = 0f
  private var lastAngle = 0f
  private var fingers = 0
  private var velocity: VelocityTracker? = null

  // Where the finger has the window, which the target can hold elsewhere.
  private var dragX = 0f
  private var dragY = 0f
  private var catchingUp = false

  private var overTarget = false
  private var targetShown = 0f
  private var targetGoal = 0f
  private var targetAnimator: ValueAnimator? = null
  private var closeShown = 1f

  private var rimColor = 0
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = dp(1f)
  }
  private val targetPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val crossPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeWidth = dp(2f)
  }

  private val roundOutline = object : ViewOutlineProvider() {
    // The content scales with the window, so its own corner shrinks as the window grows.
    override fun getOutline(view: View, outline: Outline) =
      outline.setRoundRect(0, 0, view.width, view.height, cornerRadius / max(scale.value, 0.01f))
  }

  /** One animated number: fingers set it, springs carry it on. */
  private inner class Axis(private val step: Float) {
    var value = 0f
    private var motion: SpringAnimation? = null

    fun set(next: Float) {
      motion?.cancel()
      value = next
    }

    fun springTo(target: Float, startVelocity: Float = 0f) {
      val running = motion?.takeIf { it.isRunning }
      if (running != null && startVelocity == 0f) {
        running.animateToFinalPosition(target)
        return
      }
      running?.cancel()
      val next = SpringAnimation(FloatValueHolder(value))
      next.minimumVisibleChange = step
      next.setStartVelocity(startVelocity)
      next.spring = SpringForce(target).setStiffness(420f).setDampingRatio(0.86f)
      next.addUpdateListener { _, position, _ ->
        value = position
        show()
      }
      motion = next
      next.start()
    }

    fun stop() {
      motion?.cancel()
    }
  }

  private val taps = GestureDetector(
    context,
    object : GestureDetector.SimpleOnGestureListener() {
      override fun onDown(e: MotionEvent) = true

      override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
        if (closing) return true
        if (tucked) {
          tucked = false
          settle()
        } else {
          onOpen?.invoke()
        }
        return true
      }

      override fun onDoubleTap(e: MotionEvent): Boolean {
        val largest = largestScale()
        val normal = defaultScale().coerceAtMost(largest)
        FloatingPlayerPlace.scale = if (scale.value > (normal + largest) / 2) normal else largest
        tucked = false
        settle()
        return true
      }
    },
  ).apply { setIsLongpressEnabled(false) }

  fun setRimColor(color: Int) {
    rimColor = color
    invalidate()
  }

  private val halfWidth get() = (content?.width ?: 0) * scale.value / 2
  private val halfHeight get() = (content?.height ?: 0) * scale.value / 2
  private val freeLeft get() = dp(leftInsetDp) + margin
  private val freeRight get() = width - dp(rightInsetDp) - margin
  private val freeTop get() = dp(topInsetDp) + gap
  private val freeBottom get() = max(height - bottomClearancePx - gap, freeTop + dp(SMALLEST_DP) / 2)

  private fun longSide() = max(content?.width ?: 0, content?.height ?: 0).coerceAtLeast(1).toFloat()

  private fun defaultScale() = dp(DEFAULT_DP) / longSide()

  private fun largestScale(): Float {
    val view = content ?: return 1f
    if (view.width == 0 || view.height == 0) return 1f
    return min(
      min((freeRight - freeLeft) / view.width, (freeBottom - freeTop) / view.height),
      dp(LARGEST_DP) / longSide(),
    )
  }

  private fun fitScale(wanted: Float): Float {
    val largest = largestScale()
    return wanted.coerceIn(min(dp(SMALLEST_DP) / longSide(), largest), largest)
  }

  /** Brings the window to its resting place, at once the first time and on springs from then on. */
  private fun settle(velocityX: Float = 0f, velocityY: Float = 0f) {
    val view = content ?: return
    if (held || closing || width == 0 || view.width == 0 || view.height == 0) return
    if (FloatingPlayerPlace.scale == 0f) FloatingPlayerPlace.scale = defaultScale()
    val size = fitScale(FloatingPlayerPlace.scale)
    val halfW = view.width * size / 2
    val halfH = view.height * size / 2
    val right = FloatingPlayerPlace.onRight
    val x = when {
      tucked && right -> width - dp(rightInsetDp) - peek + halfW
      tucked -> dp(leftInsetDp) + peek - halfW
      right -> freeRight - halfW
      else -> freeLeft + halfW
    }
    val top = freeTop + halfH
    val y = top + max(freeBottom - halfH - top, 0f) * FloatingPlayerPlace.height
    if (!placed) {
      placed = true
      centerX.set(x)
      centerY.set(y)
      scale.set(size)
      view.alpha = 0f
      view.animate().alpha(1f).setDuration(180).start()
      show()
    } else {
      centerX.springTo(x, velocityX)
      centerY.springTo(y, velocityY)
      scale.springTo(size)
      tilt.springTo(0f)
    }
    fadeCloseButton(!tucked)
    ViewCompat.setSystemGestureExclusionRects(
      this,
      listOf(
        Rect(
          (x - halfW).roundToInt(), (y - halfH).roundToInt(),
          (x + halfW).roundToInt(), (y + halfH).roundToInt(),
        ),
      ),
    )
  }

  private fun show() {
    val view = content ?: return
    view.translationX = centerX.value - view.left - view.width / 2f
    view.translationY = centerY.value - view.top - view.height / 2f
    view.scaleX = scale.value
    view.scaleY = scale.value
    view.rotation = tilt.value
    view.invalidateOutline()
    closeButton?.let {
      it.translationX = centerX.value + halfWidth - it.width - closeInset - it.left
      it.translationY = centerY.value - halfHeight + closeInset - it.top
    }
    invalidate()
  }

  private fun fadeCloseButton(visible: Boolean) {
    val next = if (visible) 1f else 0f
    if (closeShown == next) return
    closeShown = next
    val button = closeButton ?: return
    // Only faded: a hidden view would drop its icon and load it again.
    button.animate().alpha(next).setDuration(120).start()
  }

  // Touch

  private fun isOnWindow(x: Float, y: Float) =
    placed && !closing && abs(x - centerX.value) <= halfWidth && abs(y - centerY.value) <= halfHeight

  private fun isOnCloseButton(x: Float, y: Float): Boolean {
    val button = closeButton ?: return false
    return closeShown == 1f &&
      x >= button.x && x <= button.x + button.width && y >= button.y && y <= button.y + button.height
  }

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean =
    event.actionMasked == MotionEvent.ACTION_DOWN &&
      isOnWindow(event.x, event.y) && !isOnCloseButton(event.x, event.y)

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) {
      if (!isOnWindow(event.x, event.y)) return false
      parent?.requestDisallowInterceptTouchEvent(true)
      held = true
      moving = false
      fingers = 0
      startX = event.x
      startY = event.y
      velocity?.recycle()
      velocity = VelocityTracker.obtain()
    }
    if (!held) return false
    velocity?.addMovement(event)
    taps.onTouchEvent(event)
    follow(event)
    if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
      release(cancelled = action == MotionEvent.ACTION_CANCEL)
    }
    return true
  }

  /** Moves, resizes and tilts the window about the middle of the fingers. */
  private fun follow(event: MotionEvent) {
    val lifted = if (event.actionMasked == MotionEvent.ACTION_POINTER_UP) event.actionIndex else -1
    val down = (0 until event.pointerCount).filter { it != lifted }.take(2)
    val first = down.first()
    val second = down.last()
    val x = (event.getX(first) + event.getX(second)) / 2
    val y = (event.getY(first) + event.getY(second)) / 2
    val spanX = event.getX(second) - event.getX(first)
    val spanY = event.getY(second) - event.getY(first)
    val span = hypot(spanX, spanY)
    val angle = Math.toDegrees(atan2(spanY, spanX).toDouble()).toFloat()

    val sameFingers = down.size == fingers && event.actionMasked == MotionEvent.ACTION_MOVE
    if (sameFingers) {
      if (!moving && (down.size == 2 || hypot(x - startX, y - startY) > touchSlop)) beginMoving()
      if (moving && down.size == 2) {
        val previous = if (overTarget) fitScale(FloatingPlayerPlace.scale) else scale.value
        overTarget = false
        val next = if (lastSpan > 0) fitScale(previous * span / lastSpan) else previous
        // A finger crossing half a turn flips the angle's sign, not the window.
        val turn = ((angle - lastAngle + 540f) % 360f) - 180f
        val radians = Math.toRadians(turn.toDouble())
        val grow = next / previous
        val armX = (centerX.value - lastX) * grow
        val armY = (centerY.value - lastY) * grow
        centerX.set(x + (armX * cos(radians) - armY * sin(radians)).toFloat())
        centerY.set(y + (armX * sin(radians) + armY * cos(radians)).toFloat())
        scale.set(next)
        tilt.set((tilt.value + turn + 540f) % 360f - 180f)
        // Kept as the fingers leave it, so lifting them one by one does not undo the resize.
        FloatingPlayerPlace.scale = next
        showTarget(false)
        show()
      } else if (moving) {
        dragBy(x, y)
      }
    } else if (down.size == 1 && fingers == 2) {
      tilt.springTo(0f)
      dragX = centerX.value
      dragY = centerY.value
      // The speed of the pinch must not throw the window.
      velocity?.clear()
    }
    fingers = down.size
    lastX = x
    lastY = y
    lastSpan = span
    lastAngle = angle
  }

  private fun beginMoving() {
    moving = true
    tucked = false
    catchingUp = false
    axes.forEach { it.stop() }
    dragX = centerX.value
    dragY = centerY.value
    fadeCloseButton(false)
  }

  private fun dragBy(x: Float, y: Float) {
    dragX += x - lastX
    dragY += y - lastY
    showTarget(true)
    val near = hypot(x - targetX(), y - targetY()) < targetReach
    if (near != overTarget) {
      overTarget = near
      catchingUp = !near
      performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
      // The target pulls the window in, which says that letting go closes it.
      scale.springTo(
        if (near) targetRadius * 1.6f / longSide() else fitScale(FloatingPlayerPlace.scale),
      )
    }
    when {
      near -> {
        centerX.springTo(targetX())
        centerY.springTo(targetY())
      }
      catchingUp && hypot(dragX - centerX.value, dragY - centerY.value) > dp(6f) -> {
        centerX.springTo(dragX)
        centerY.springTo(dragY)
      }
      else -> {
        catchingUp = false
        centerX.set(dragX)
        centerY.set(dragY)
        show()
      }
    }
  }

  private fun release(cancelled: Boolean) {
    held = false
    val tracker = velocity
    velocity = null
    tracker?.computeCurrentVelocity(1000)
    val velocityX = if (cancelled) 0f else tracker?.xVelocity ?: 0f
    val velocityY = if (cancelled) 0f else tracker?.yVelocity ?: 0f
    tracker?.recycle()
    val dropped = overTarget && !cancelled
    overTarget = false
    showTarget(false)
    if (!moving) {
      // A touch that caught the window in flight lets it go on.
      settle()
      return
    }
    moving = false
    if (dropped) {
      close()
      return
    }
    val wasOnRight = FloatingPlayerPlace.onRight
    val landingX = centerX.value + velocityX * GLIDE_SECONDS
    val landingY = centerY.value + velocityY * GLIDE_SECONDS
    FloatingPlayerPlace.onRight = landingX > (freeLeft + freeRight) / 2
    // Pushing part of it over the side tucks it away; so does a flick at the side it rests on.
    val leftEdge = dp(leftInsetDp)
    val rightEdge = width - dp(rightInsetDp)
    val tuckAt = halfWidth * 2 * TUCK_SHARE
    tucked = if (FloatingPlayerPlace.onRight) {
      centerX.value + halfWidth - rightEdge > tuckAt || (wasOnRight && landingX > rightEdge && velocityX > 0)
    } else {
      leftEdge - (centerX.value - halfWidth) > tuckAt || (!wasOnRight && landingX < leftEdge && velocityX < 0)
    }
    val room = freeBottom - freeTop - 2 * halfHeight
    FloatingPlayerPlace.height =
      if (room <= 0f) 0f else ((landingY - halfHeight - freeTop) / room).coerceIn(0f, 1f)
    settle(velocityX, velocityY)
  }

  private fun close() {
    closing = true
    axes.forEach { it.stop() }
    invalidate()
    content?.animate()?.alpha(0f)?.setDuration(140)?.withEndAction { onClose?.invoke() }?.start()
  }

  // The target a drag closes the window on

  private fun targetX() = width / 2f
  private fun targetY() = height - bottomClearancePx - gap - targetRadius * 1.4f

  private fun showTarget(visible: Boolean) {
    val next = if (visible) 1f else 0f
    if (targetGoal == next) return
    targetGoal = next
    targetAnimator?.cancel()
    targetAnimator = ValueAnimator.ofFloat(targetShown, next).apply {
      duration = 160
      interpolator = DecelerateInterpolator()
      addUpdateListener {
        targetShown = it.animatedValue as Float
        invalidate()
      }
      start()
    }
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (targetShown > 0f) drawTarget(canvas)
    super.dispatchDraw(canvas)
    val view = content ?: return
    if (!placed || closing || rimColor == 0) return
    val save = canvas.save()
    canvas.translate(centerX.value, centerY.value)
    canvas.rotate(tilt.value)
    rimPaint.color = rimColor
    rimPaint.alpha = (Color.alpha(rimColor) * view.alpha).roundToInt()
    canvas.drawRoundRect(-halfWidth, -halfHeight, halfWidth, halfHeight, cornerRadius, cornerRadius, rimPaint)
    canvas.restoreToCount(save)
  }

  private fun drawTarget(canvas: Canvas) {
    val x = targetX()
    val y = targetY() + (1f - targetShown) * targetRadius
    val radius = targetRadius * (if (overTarget) 1.2f else 1f)
    targetPaint.color = if (overTarget) 0xFFDC2626.toInt() else 0xFF27272A.toInt()
    targetPaint.alpha = (targetShown * 235).roundToInt()
    canvas.drawCircle(x, y, radius, targetPaint)
    crossPaint.color = 0xFFFFFFFF.toInt()
    crossPaint.alpha = (targetShown * 255).roundToInt()
    val arm = dp(7f)
    canvas.drawLine(x - arm, y - arm, x + arm, y + arm, crossPaint)
    canvas.drawLine(x + arm, y - arm, x - arm, y + arm, crossPaint)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    content?.let {
      if (it.outlineProvider !== roundOutline) {
        it.outlineProvider = roundOutline
        it.clipToOutline = true
      }
    }
    if (placed) show()
    settle()
  }

  override fun onDetachedFromWindow() {
    axes.forEach { it.stop() }
    targetAnimator?.cancel()
    super.onDetachedFromWindow()
  }

  private companion object {
    const val DEFAULT_DP = 184f
    const val SMALLEST_DP = 120f
    const val LARGEST_DP = 560f
    /** How much of its width has to be over the side for the window to tuck away. */
    const val TUCK_SHARE = 0.35f
    /** How long a flick carries the window before the side it will rest on is picked. */
    const val GLIDE_SECONDS = 0.15f
  }
}
