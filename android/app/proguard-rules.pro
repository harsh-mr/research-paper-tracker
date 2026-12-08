# Keep JavaScriptInterface methods used by Quanta Feed WebView bridge
-keepclassmembers class com.quantafeed.app.QuantaWebBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface, *Annotation*
