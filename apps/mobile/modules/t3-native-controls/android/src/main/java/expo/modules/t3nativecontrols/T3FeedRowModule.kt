package expo.modules.t3nativecontrols

import android.content.Context
import android.content.pm.ApplicationInfo
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.ScrollView
import androidx.core.view.OneShotPreDrawListener
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

class T3FeedRowModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("T3FeedRow")
    View(T3FeedRow::class) {
      Prop("rowIndex") { view: T3FeedRow, index: Int -> view.rowIndex = index }
    }
  }
}

// Fabric can wrap text at the new width before LegendList commits the next absolute top.
// Observe the position cell, leaving the disclosure animation on its child untouched.
class T3FeedRow(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var geometry: FeedGeometry? = null
  var rowIndex = -1
    set(value) {
      if (field == value) return
      field = value
      geometry?.schedule()
    }
  lateinit var cell: ViewGroup
    private set
  var shift = 0
    private set

  private val changed = View.OnLayoutChangeListener { _, l, _, r, _, oldL, _, oldR, _ ->
    geometry?.schedule(narrowed = r - l < oldR - oldL)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val row = parent as? ViewGroup ?: return
    // Fabric may flatten the absolute wrapper into the non-collapsible row.
    val host = row.parent as? ViewGroup ?: return
    val position = if (host.childCount == 1 && host !is ScrollView) host else row
    val layer = position.parent as? ViewGroup ?: return
    val scroll = generateSequence<android.view.ViewParent>(layer) { it.parent }.filterIsInstance<ScrollView>()
      .firstOrNull() ?: return
    cell = position
    val group = layer.getTag(R.id.t3_feed_geometry) as? FeedGeometry
      ?: FeedGeometry(layer, scroll).also { layer.setTag(R.id.t3_feed_geometry, it) }
    geometry = group
    group.rows.add(this)
    cell.addOnLayoutChangeListener(changed)
    group.schedule()
  }

  override fun onDetachedFromWindow() {
    geometry?.let {
      cell.removeOnLayoutChangeListener(changed)
      move(0)
      it.remove(this)
      geometry = null
    }
    super.onDetachedFromWindow()
  }

  fun move(offset: Int) {
    if (shift == offset) return
    if (cell.translationY != shift.toFloat()) {
      shift = 0
      return
    }
    cell.translationY = offset.toFloat()
    if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
      Log.d("T3FeedRow", "row=$rowIndex width=${cell.width} top=${cell.top} height=${cell.height} shift=$offset")
    }
    shift = offset
  }
}

private class FeedGeometry(private val layer: ViewGroup, private val scroll: ScrollView) {
  val rows = mutableSetOf<T3FeedRow>()
  private var pending: OneShotPreDrawListener? = null
  private var correcting = false

  fun remove(row: T3FeedRow) {
    rows.remove(row)
    if (rows.isEmpty()) {
      pending?.removeListener()
      layer.setTag(R.id.t3_feed_geometry, null)
    } else {
      schedule()
    }
  }

  fun schedule(narrowed: Boolean = false) {
    if (narrowed) correcting = true
    if (!correcting || pending != null) return
    pending = OneShotPreDrawListener.add(layer) {
      pending = null
      settle()
    }
  }

  private fun settle() {
    val mounted = rows.filter {
      it.rowIndex >= 0 && it.cell.top >= 0 && it.cell.height > 0 &&
        it.cell.alpha == 1f && it.cell.translationY == it.shift.toFloat()
    }.sortedBy { it.rowIndex }
    rows.forEach { if (it.shift != 0 && it !in mounted) it.move(0) }
    if (mounted.isEmpty()) {
      correcting = false
      return
    }

    // Keep the end stationary for a pinned feed. In history keep the cell at the
    // reading line stationary. Never adjust scrollY or write back estimated sizes.
    val content = scroll.getChildAt(0) ?: return
    val location = IntArray(2)
    scroll.getLocationInWindow(location)
    val midpoint = location[1] + scroll.height / 2
    layer.getLocationInWindow(location)
    val line = midpoint - location[1]
    val atEnd = scroll.scrollY + scroll.height - scroll.paddingBottom >= content.bottom
    val anchor = if (atEnd && scroll.scrollY > 0) {
      mounted.lastIndex
    } else {
      mounted.indexOfLast { it.cell.top <= line }.coerceAtLeast(0)
    }
    if (layer.context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
      Log.d("T3FeedRow", "anchor=${mounted[anchor].rowIndex} count=${mounted.size} scroll=${scroll.scrollY} end=$atEnd")
    }
    mounted[anchor].move(0)
    for (i in anchor - 1 downTo 0) {
      val row = mounted[i]
      val next = mounted[i + 1]
      row.move(if (adjacent(row, next)) minOf(0, next.cell.top + next.shift - row.cell.bottom) else 0)
    }
    for (i in anchor + 1 until mounted.size) {
      val row = mounted[i]
      val prev = mounted[i - 1]
      row.move(if (adjacent(prev, row)) maxOf(0, prev.cell.bottom + prev.shift - row.cell.top) else 0)
    }
    correcting = mounted.any { it.shift != 0 }
  }

  private fun adjacent(a: T3FeedRow, b: T3FeedRow) =
    a.rowIndex + 1 == b.rowIndex && a.cell.top < b.cell.top && a.cell.left == b.cell.left
}
