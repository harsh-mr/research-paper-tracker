package com.quantafeed.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.widget.Toast

/**
 * Minimal, secure JavaScript bridge connecting Quanta Feed web UI to native Android capabilities:
 * live theme bar sync, native Share sheet, reliable ClipboardManager, blob file export,
 * and smart Android Back gesture overlay dismissal.
 */
class QuantaWebBridge(
    private val activity: MainActivity,
) {
    @JavascriptInterface
    fun onThemeChanged(theme: String?) {
        val dark = theme?.trim()?.lowercase() == "dark"
        activity.runOnUiThread {
            if (!activity.isWebViewOnAllowedHost()) return@runOnUiThread
            activity.applySystemTheme(dark)
        }
    }

    @JavascriptInterface
    fun shareText(title: String?, text: String?, url: String?) {
        activity.runOnUiThread {
            if (!activity.isWebViewOnAllowedHost()) return@runOnUiThread
            val parts = listOfNotNull(
                text?.trim()?.takeIf { it.isNotEmpty() },
                url?.trim()?.takeIf { it.isNotEmpty() },
            )
            val body = parts.joinToString("\n").ifBlank { title?.trim().orEmpty() }
            if (body.isBlank()) return@runOnUiThread

            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                if (!title.isNullOrBlank()) {
                    putExtra(Intent.EXTRA_SUBJECT, title.trim())
                }
                putExtra(Intent.EXTRA_TEXT, body)
            }
            val chooser = Intent.createChooser(
                sendIntent,
                activity.getString(R.string.share_chooser_title),
            )
            activity.startActivity(chooser)
        }
    }

    @JavascriptInterface
    fun copyToClipboard(text: String?) {
        val value = text ?: return
        activity.runOnUiThread {
            if (!activity.isWebViewOnAllowedHost()) return@runOnUiThread
            val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            cm?.setPrimaryClip(ClipData.newPlainText("Quanta Feed", value))
        }
    }

    @JavascriptInterface
    fun saveFile(filename: String?, mimeType: String?, base64Data: String?) {
        val name = filename?.takeIf { it.isNotBlank() } ?: "quanta-feed-export.txt"
        val data = base64Data ?: return
        val mime = mimeType ?: "application/octet-stream"
        activity.runOnUiThread {
            if (!activity.isWebViewOnAllowedHost()) return@runOnUiThread
            Thread {
                val ok = FileExportHelper.saveBase64File(activity, name, mime, data)
                activity.runOnUiThread {
                    val msg = if (ok) {
                        activity.getString(R.string.saved_file_toast, name)
                    } else {
                        activity.getString(R.string.save_file_failed, name)
                    }
                    Toast.makeText(activity, msg, Toast.LENGTH_SHORT).show()
                }
            }.start()
        }
    }

    @JavascriptInterface
    fun haptic(kind: String?) {
        activity.runOnUiThread {
            if (!activity.isWebViewOnAllowedHost()) return@runOnUiThread
            val code = when (kind) {
                "confirm" -> HapticFeedbackConstants.LONG_PRESS
                else -> HapticFeedbackConstants.KEYBOARD_TAP
            }
            activity.window.decorView.performHapticFeedback(code)
        }
    }

    companion object {
        const val INTERFACE_NAME = "QuantaAndroid"

        /**
         * Injected once per page load on allowed Quanta Feed hosts. Idempotent.
         */
        val BRIDGE_JS: String = """
            (function() {
              if (window.__quantaAndroidBridged || !window.QuantaAndroid) return;
              window.__quantaAndroidBridged = true;

              function syncTheme() {
                try {
                  var t = document.documentElement.dataset.theme || 'light';
                  window.QuantaAndroid.onThemeChanged(t);
                } catch (_) {}
              }
              syncTheme();
              try {
                new MutationObserver(syncTheme).observe(document.documentElement, {
                  attributes: true,
                  attributeFilter: ['data-theme']
                });
              } catch (_) {}

              // Native Android Share Sheet via navigator.share
              try {
                if (typeof navigator.share !== 'function') {
                  navigator.share = function(data) {
                    return new Promise(function(resolve) {
                      var d = data || {};
                      window.QuantaAndroid.shareText(
                        String(d.title || ''),
                        String(d.text || ''),
                        String(d.url || '')
                      );
                      resolve();
                    });
                  };
                }
              } catch (_) {}

              // Resilient clipboard write fallback for Android WebView
              try {
                var origClip = navigator.clipboard;
                var origWrite = origClip && origClip.writeText ? origClip.writeText.bind(origClip) : null;
                var wrappedWrite = function(text) {
                  var str = String(text == null ? '' : text);
                  if (origWrite) {
                    return origWrite(str).catch(function() {
                      window.QuantaAndroid.copyToClipboard(str);
                    });
                  }
                  window.QuantaAndroid.copyToClipboard(str);
                  return Promise.resolve();
                };
                if (origClip) {
                  try { origClip.writeText = wrappedWrite; } catch (_) {
                    Object.defineProperty(navigator, 'clipboard', {
                      value: { writeText: wrappedWrite },
                      configurable: true
                    });
                  }
                } else {
                  Object.defineProperty(navigator, 'clipboard', {
                    value: { writeText: wrappedWrite },
                    configurable: true
                  });
                }
              } catch (_) {}

              // Intercept blob: <a download> exports (.json backup, .bib export)
              document.addEventListener('click', function(ev) {
                var el = ev.target;
                while (el && el.tagName !== 'A') el = el.parentElement;
                if (!el || !el.hasAttribute('download')) return;
                var href = el.getAttribute('href') || '';
                if (!href.startsWith('blob:')) return;
                ev.preventDefault();
                var filename = el.getAttribute('download') || 'quanta-feed-export.txt';
                fetch(href)
                  .then(function(r) { return r.blob(); })
                  .then(function(blob) {
                    var reader = new FileReader();
                    reader.onloadend = function() {
                      if (typeof reader.result === 'string') {
                        window.QuantaAndroid.saveFile(
                          filename,
                          blob.type || 'application/octet-stream',
                          reader.result
                        );
                      }
                    };
                    reader.readAsDataURL(blob);
                  })
                  .catch(function() {});
              }, true);

              // Smart Android Back gesture: dismiss active overlays before navigating back
              window.__quantaHandleBack = function() {
                var mobileSearch = document.querySelector('.topbar-search.mobile-open');
                if (mobileSearch) {
                  var toggle = document.querySelector('.topbar-mobile-search-toggle');
                  var clearBtn = mobileSearch.querySelector('.search-clear');
                  if (clearBtn) clearBtn.click();
                  if (toggle) toggle.click();
                  return true;
                }
                var overlay = document.querySelector(
                  '.figure-lightbox-backdrop, .modal-backdrop, .deeper-backdrop, .deeper-drawer, .detail-pane, .tune-popover, .topbar-more-menu, .feed-view-menu, .view-onboarding-sheet'
                );
                if (overlay) {
                  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                  return true;
                }
                return false;
              };
            })();
        """.trimIndent()
    }
}
