package com.quantafeed.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle

/**
 * Opens external URLs (arXiv PDFs, GitHub repos, Hugging Face papers) in a theme-tinted
 * Chrome Custom Tab with zero extra library dependencies, falling back to the default browser.
 */
object CustomTabsHelper {
    private const val ACTION_CUSTOM_TABS_CONNECTION =
        "android.support.customtabs.action.CustomTabsService"
    private const val EXTRA_SESSION = "android.support.customtabs.extra.SESSION"
    private const val EXTRA_TOOLBAR_COLOR = "android.support.customtabs.extra.TOOLBAR_COLOR"
    private const val EXTRA_SECONDARY_TOOLBAR_COLOR =
        "android.support.customtabs.extra.SECONDARY_TOOLBAR_COLOR"
    private const val EXTRA_NAVIGATION_BAR_COLOR =
        "androidx.browser.customtabs.extra.NAVIGATION_BAR_COLOR"
    private const val EXTRA_COLOR_SCHEME = "androidx.browser.customtabs.extra.COLOR_SCHEME"
    private const val EXTRA_TITLE_VISIBILITY = "android.support.customtabs.extra.TITLE_VISIBILITY"
    private const val EXTRA_ENABLE_URLBAR_HIDING =
        "android.support.customtabs.extra.ENABLE_URLBAR_HIDING"
    private const val EXTRA_SHARE_MENU_ITEM = "android.support.customtabs.extra.SHARE_MENU_ITEM"

    private const val COLOR_SCHEME_LIGHT = 1
    private const val COLOR_SCHEME_DARK = 2
    private const val SHOW_PAGE_TITLE = 1

    fun openExternalUrl(context: Context, uri: Uri, isDarkTheme: Boolean) {
        val scheme = uri.scheme?.lowercase() ?: return
        if (scheme != "https" && scheme != "http") {
            openGenericIntent(context, uri)
            return
        }

        val toolbarColor = if (isDarkTheme) 0xFF15171A.toInt() else 0xFFFFFFFF.toInt()
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            val extras = Bundle().apply {
                putBinder(EXTRA_SESSION, null)
            }
            putExtras(extras)
            putExtra(EXTRA_TOOLBAR_COLOR, toolbarColor)
            putExtra(EXTRA_SECONDARY_TOOLBAR_COLOR, toolbarColor)
            putExtra(EXTRA_NAVIGATION_BAR_COLOR, toolbarColor)
            putExtra(
                EXTRA_COLOR_SCHEME,
                if (isDarkTheme) COLOR_SCHEME_DARK else COLOR_SCHEME_LIGHT,
            )
            putExtra(EXTRA_TITLE_VISIBILITY, SHOW_PAGE_TITLE)
            putExtra(EXTRA_ENABLE_URLBAR_HIDING, true)
            putExtra(EXTRA_SHARE_MENU_ITEM, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        findCustomTabsPackage(context, uri)?.let { pkg ->
            intent.setPackage(pkg)
        }

        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            intent.setPackage(null)
            try {
                context.startActivity(intent)
            } catch (_: ActivityNotFoundException) {
                // No browser installed
            }
        }
    }

    private fun openGenericIntent(context: Context, uri: Uri) {
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // No handler available
        }
    }

    private fun findCustomTabsPackage(context: Context, uri: Uri): String? {
        val pm = context.packageManager
        val viewIntent = Intent(Intent.ACTION_VIEW, uri)
        val defaultPkg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.resolveActivity(viewIntent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.resolveActivity(viewIntent, 0)
        }?.activityInfo?.packageName

        val serviceIntent = Intent(ACTION_CUSTOM_TABS_CONNECTION)
        val services = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentServices(serviceIntent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentServices(serviceIntent, 0)
        }
        val supported = services.mapNotNull { it.serviceInfo?.packageName }.toSet()
        if (supported.isEmpty()) return null

        if (defaultPkg != null && defaultPkg in supported) return defaultPkg
        val preferredOrder = listOf(
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "org.mozilla.firefox",
            "com.brave.browser",
            "com.microsoft.emmx",
        )
        return preferredOrder.firstOrNull { it in supported } ?: supported.first()
    }
}
