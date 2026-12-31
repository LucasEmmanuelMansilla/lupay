package com.lupay.windowguard

import android.os.Build
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
import android.view.View
import android.view.Window
import android.view.WindowManager.LayoutParams.FLAG_SECURE

/** A window of the app that hides from captures and rejects covered touches while it has guards. */
internal class GuardedWindow(private val window: Window) {
  private val guards = mutableSetOf<WindowGuardView>()
  private var wasSecure = false

  init {
    // It stays there for good: another library may have wrapped it later, and could not be undone.
    window.callback = TouchFilter(window.callback)
  }

  fun isOf(view: View) = window.decorView === view.rootView

  fun isOf(other: Window) = window === other

  fun add(guard: WindowGuardView) {
    if (guards.isEmpty()) {
      wasSecure = window.attributes.flags and FLAG_SECURE != 0
      window.addFlags(FLAG_SECURE)
      protect(true)
    }
    guards.add(guard)
  }

  fun remove(guard: WindowGuardView) {
    if (!guards.remove(guard) || guards.isNotEmpty()) {
      return
    }
    if (!wasSecure) {
      window.clearFlags(FLAG_SECURE)
    }
    protect(false)
  }

  private fun protect(isOn: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      window.setHideOverlayWindows(isOn)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      // Only screen readers and other tools for people with disabilities can read what is inside.
      window.decorView.setAccessibilityDataSensitive(
        if (isOn) View.ACCESSIBILITY_DATA_SENSITIVE_YES else View.ACCESSIBILITY_DATA_SENSITIVE_AUTO
      )
    }
  }

  private fun isCovered(event: MotionEvent): Boolean {
    // From Android 12 the system already hides the other apps: what is left on a side is its own.
    val covered = if (Build.VERSION.SDK_INT in Build.VERSION_CODES.Q until Build.VERSION_CODES.S) {
      MotionEvent.FLAG_WINDOW_IS_OBSCURED or MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED
    } else {
      MotionEvent.FLAG_WINDOW_IS_OBSCURED
    }
    return guards.isNotEmpty() && event.flags and covered != 0
  }

  private inner class TouchFilter(private val next: Window.Callback) : Window.Callback by next {
    private var isTouching = false

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
      val isStart = event.actionMasked == MotionEvent.ACTION_DOWN
      val isRejected = isCovered(event)
      if (isStart || isRejected) {
        guards.forEach { it.report(isRejected) }
      }
      if (isRejected) {
        if (isTouching) {
          // Something appeared in the middle of the gesture: whoever received the start must know.
          isTouching = false
          val cancel = MotionEvent.obtain(event).apply { action = MotionEvent.ACTION_CANCEL }
          next.dispatchTouchEvent(cancel)
          cancel.recycle()
        }
        return true
      }
      if (isStart) {
        isTouching = true
      } else if (!isTouching) {
        return true // The rest of a gesture that was rejected.
      }
      if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
        isTouching = false
      }
      return next.dispatchTouchEvent(event)
    }

    // Kotlin does not delegate the methods that Java gives already written.
    override fun onProvideKeyboardShortcuts(data: List<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) =
      next.onProvideKeyboardShortcuts(data, menu, deviceId)

    override fun onPointerCaptureChanged(hasCapture: Boolean) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        next.onPointerCaptureChanged(hasCapture)
      }
    }
  }
}
