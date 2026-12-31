package com.lupay.windowguard

import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** Draws nothing. The window where it is stays protected while it is there. */
class WindowGuardView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onCoveredChange by EventDispatcher()
  private var isCovered = false

  private val windows get() = appContext.registry.getModule<WindowGuardModule>()

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    windows?.attach(this)
  }

  override fun onDetachedFromWindow() {
    windows?.detach(this)
    super.onDetachedFromWindow()
  }

  internal fun report(covered: Boolean) {
    if (covered != isCovered) {
      isCovered = covered
      onCoveredChange(mapOf("isCovered" to covered))
    }
  }
}
