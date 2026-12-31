package com.lupay.windowguard

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.view.Window
import android.view.accessibility.AccessibilityManager
import com.facebook.react.bridge.ReactContext
import com.facebook.react.interfaces.ExtraWindowEventListener
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PLAY_STORE = "com.android.vending"

class WindowGuardModule : Module(), ExtraWindowEventListener {
  private val windows = mutableListOf<GuardedWindow>()
  /** The ones inside a modal may arrive before React Native says that its window exists. */
  private val waiting = mutableSetOf<WindowGuardView>()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WindowGuard")

    OnCreate {
      (appContext.reactContext as? ReactContext)?.addExtraWindowEventListener(this@WindowGuardModule)
    }

    OnDestroy {
      (appContext.reactContext as? ReactContext)?.removeExtraWindowEventListener(this@WindowGuardModule)
    }

    /** The names of the active services that can read the screen and that nobody vouches for. */
    Function("listUnknownServices") {
      context.getSystemService(AccessibilityManager::class.java)
        .getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
        .filterNot(::isTrusted)
        .map { it.resolveInfo.loadLabel(context.packageManager).toString() }
    }

    View(WindowGuardView::class) {
      Events("onCoveredChange")
    }
  }

  internal fun attach(view: WindowGuardView) {
    val activityWindow = appContext.currentActivity?.window
    if (activityWindow != null && activityWindow.decorView === view.rootView) {
      register(activityWindow)
    }
    val window = windows.find { it.isOf(view) }
    if (window == null) {
      waiting.add(view)
    } else {
      window.add(view)
    }
  }

  internal fun detach(view: WindowGuardView) {
    waiting.remove(view)
    windows.forEach { it.remove(view) }
  }

  override fun onExtraWindowCreate(window: Window) {
    val guarded = register(window)
    waiting.filter(guarded::isOf).forEach {
      waiting.remove(it)
      guarded.add(it)
    }
  }

  override fun onExtraWindowDestroy(window: Window) {
    windows.removeAll { it.isOf(window) }
  }

  private fun register(window: Window): GuardedWindow =
    windows.find { it.isOf(window) } ?: GuardedWindow(window).also(windows::add)

  /** It came with the phone, or the store reviewed it as a tool for people with disabilities. */
  private fun isTrusted(service: AccessibilityServiceInfo): Boolean {
    val app = service.resolveInfo.serviceInfo.applicationInfo
    val isFromSystem = app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
    return isFromSystem || (
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        service.isAccessibilityTool &&
        installerOf(app.packageName) == PLAY_STORE
      )
  }

  private fun installerOf(packageName: String): String? =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      null
    } else {
      try {
        context.packageManager.getInstallSourceInfo(packageName).installingPackageName
      } catch (_: PackageManager.NameNotFoundException) {
        null
      }
    }
}
