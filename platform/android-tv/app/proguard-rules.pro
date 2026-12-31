# 舱集原生壳混淆规则（当前壳体积极小，release 未启用 minify）
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
