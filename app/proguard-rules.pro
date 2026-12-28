# Preserve @JavascriptInterface methods for the WebView bridge if minification is enabled.
-keepattributes *Annotation*
-keepclassmembers class com.abner.mygoals.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
