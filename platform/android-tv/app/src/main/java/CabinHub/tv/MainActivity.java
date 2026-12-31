package CabinHub.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.KeyEvent;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import android.net.Uri;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 舱集 · 车机原生壳（当前仅启用车机形态，电视形态暂不启用）
 *
 * 1. WebView 通过虚拟同源域名 https://cabinhub.assets/web/ 加载 assets 内嵌的 Web 应用，
 *    使 ES Module 可以正常加载（file:// 下会被 CORS 拦截）。
 * 2. 遥控器 / 方向盘按键在 Activity 层统一转成语义动作，注入 Web 内核的 bus，
 *    不依赖各厂商 WebView 对 DPAD KeyEvent 的透传差异。
 * 3. 纵向滚动由 Web 内核的 attachScroll 接管，兼容触摸滑动与遥控器翻页。
 */
public class MainActivity extends Activity {

    private static final String TAG = "CabinHub";
    private static final String ASSET_ORIGIN = "https://cabinhub.assets";
    private static final String WEB_PREFIX = ASSET_ORIGIN + "/web/";

    private static final String FILE_PROVIDER = "CabinHub.tv.fileprovider";

    private WebView webView;
    private long updateDownloadId = -1;
    private final List<String> updateDownloadUrls = new ArrayList<>();
    private int updateDownloadIndex = 0;
    private BroadcastReceiver downloadReceiver;
    private final Handler updateProgressHandler = new Handler(Looper.getMainLooper());
    private Runnable updateProgressRunnable;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.addJavascriptInterface(new NativeBridge(), "CabinHubNative");
        setContentView(webView);
        webView.requestFocus();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // 业务 JSON 可部署在 HTTPS 或车机内网 HTTP 服务，允许虚拟域名页面读取 HTTP 配置
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // 低配车机：开启 HTTP 缓存、关闭非必要能力与平滑过渡合成，降低内存与 GPU 开销
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setEnableSmoothTransition(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        settings.setDatabaseEnabled(false);
        settings.setUserAgentString(settings.getUserAgentString() + " CabinHub-Car/0.2.0");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.WARNING
                        || message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    Log.w(TAG, "[webview] " + message.message() + " @ " + message.lineNumber());
                }
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, android.webkit.WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(WEB_PREFIX)) {
                    // 使用 getPath() 忽略 ?packaged=1 / ?config= 等查询参数
                    String path = request.getUrl().getPath();
                    if (path == null) path = "/" + url.substring(WEB_PREFIX.length());
                    return loadAsset(path.startsWith("/") ? path.substring(1) : path);
                }
                // 远程业务 JSON 由壳层转发并补齐 CORS 响应头，
                // 兼容 phpStudy / 车机内网等未配置 Access-Control-Allow-Origin 的服务器
                if ("GET".equalsIgnoreCase(request.getMethod())
                        && isConfigRequest(request.getUrl())) {
                    return fetchConfig(request.getUrl().toString());
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        // packaged=1 标记 APK 内嵌环境：业务 JSON 不随包附带，只能从网络加载
        String startUrl = WEB_PREFIX + "index.html?packaged=1";
        String configUrl = getIntent().getStringExtra("config_url");
        if (configUrl != null && !configUrl.trim().isEmpty()) {
            try {
                startUrl += "&config=" + URLEncoder.encode(configUrl.trim(), "UTF-8");
            } catch (java.io.UnsupportedEncodingException ignored) { /* UTF-8 必然可用 */ }
        }
        webView.loadUrl(startUrl);
    }

    /** 供 Web 内核调用的原生能力：版本读取、缓存统计/清理、APP 自身更新下载 */
    @SuppressLint("JavascriptInterface")
    private class NativeBridge {
        @JavascriptInterface
        public String getAppVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "0.2.0";
            }
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (Exception e) {
                return 0;
            }
        }

        @JavascriptInterface
        public long getCacheSize() {
            long total = 0;
            if (getCacheDir() != null) total += dirSize(getCacheDir());
            if (getExternalCacheDir() != null) total += dirSize(getExternalCacheDir());
            return total;
        }

        @JavascriptInterface
        public void clearCache() {
            runOnUiThread(() -> {
                try {
                    webView.clearCache(true);
                    webView.clearFormData();
                } catch (Exception ignored) { /* WebView 已销毁 */ }
            });
        }

        @JavascriptInterface
        public boolean downloadAppUpdate(String url) {
            return downloadAppUpdate(url, "");
        }

        @JavascriptInterface
        public boolean downloadAppUpdate(String url, String fallbackUrl) {
            if (url == null || !url.toLowerCase(Locale.ROOT).startsWith("http")) return false;
            List<String> urls = new ArrayList<>();
            urls.add(url);
            if (fallbackUrl != null && fallbackUrl.toLowerCase(Locale.ROOT).startsWith("http")
                    && !urls.contains(fallbackUrl)) {
                urls.add(fallbackUrl);
            }
            return downloadAppUpdateList(new JSONArray(urls).toString());
        }

        /** Web 层传入多代理下载地址 JSON 数组，单个节点失败时自动尝试下一个 */
        @JavascriptInterface
        public boolean downloadAppUpdateList(String urlsJson) {
            List<String> urls = new ArrayList<>();
            try {
                JSONArray arr = new JSONArray(urlsJson == null ? "" : urlsJson);
                for (int i = 0; i < arr.length(); i++) {
                    String u = arr.optString(i, "");
                    if (u.toLowerCase(Locale.ROOT).startsWith("http") && !urls.contains(u)) {
                        urls.add(u);
                    }
                }
            } catch (Exception ignored) { /* 参数非法时按空列表处理 */ }
            if (urls.isEmpty()) return false;
            runOnUiThread(() -> startUpdateDownloads(urls));
            return true;
        }

        @JavascriptInterface
        public void cancelAppUpdateDownload() {
            runOnUiThread(() -> MainActivity.this.cancelAppUpdateDownload());
        }
    }

    private static long dirSize(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return 0;
        long total = 0;
        for (File f : files) total += f.isDirectory() ? dirSize(f) : f.length();
        return total;
    }

    private void emitUpdateEvent(String event, JSONObject payload) {
        if (webView == null) return;
        try {
            String data = payload == null ? "{}" : payload.toString();
            webView.evaluateJavascript(
                    "window.CabinHub&&window.CabinHub.bus.emit('" + event + "'," + data + ");", null);
        } catch (Exception ignored) { /* WebView 已销毁 */ }
    }

    private void stopProgressPolling() {
        if (updateProgressRunnable != null) {
            updateProgressHandler.removeCallbacks(updateProgressRunnable);
            updateProgressRunnable = null;
        }
    }

    private void startProgressPolling() {
        stopProgressPolling();
        updateProgressRunnable = new Runnable() {
            @Override
            public void run() {
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm == null || updateDownloadId < 0) return;
                DownloadManager.Query q = new DownloadManager.Query();
                q.setFilterById(updateDownloadId);
                try (Cursor c = dm.query(q)) {
                    if (c != null && c.moveToFirst()) {
                        int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING) {
                            long current = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                            long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                            try {
                                emitUpdateEvent("app:update-progress",
                                        new JSONObject().put("current", current).put("total", total));
                            } catch (Exception ignored) { /* JSON 构造异常忽略 */ }
                            updateProgressHandler.postDelayed(this, 500);
                            return;
                        }
                    }
                }
                stopProgressPolling();
            }
        };
        updateProgressHandler.postDelayed(updateProgressRunnable, 500);
    }

    private void cancelAppUpdateDownload() {
        stopProgressPolling();
        boolean active = updateDownloadId >= 0;
        if (active) {
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm != null) dm.remove(updateDownloadId);
            updateDownloadId = -1;
        }
        updateDownloadUrls.clear();
        updateDownloadIndex = 0;
        // 仅真正取消进行中的下载时通知 Web 层，避免启动新下载前的清理误触状态回退
        if (active) emitUpdateEvent("app:update-download-canceled", null);
    }

    private void startUpdateDownloads(List<String> urls) {
        cancelAppUpdateDownload();
        updateDownloadUrls.addAll(urls);
        updateDownloadIndex = 0;
        enqueueUpdateDownload(updateDownloadUrls.get(0));
    }

    private void enqueueUpdateDownload(String url) {
        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        if (dm == null) {
            emitUpdateEvent("app:update-download-error", null);
            return;
        }
        File base = getExternalCacheDir() != null ? getExternalCacheDir() : getCacheDir();
        File dir = new File(base, "update");
        if (!dir.exists()) dir.mkdirs();
        File target = new File(dir, "cabinhub-update.apk");
        if (target.exists()) target.delete();

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
        req.setDestinationUri(Uri.fromFile(target));
        req.setMimeType("application/vnd.android.package-archive");
        req.setTitle("舱集新版本安装包");
        req.setDescription("下载完成后点击安装");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        updateDownloadId = dm.enqueue(req);
        startProgressPolling();

        if (downloadReceiver == null) {
            downloadReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                    if (id != updateDownloadId) return;
                    DownloadManager manager = (DownloadManager) context.getSystemService(DOWNLOAD_SERVICE);
                    if (manager == null) return;
                    DownloadManager.Query q = new DownloadManager.Query();
                    q.setFilterById(id);
                    int status = -1;
                    try (Cursor c = manager.query(q)) {
                        if (c != null && c.moveToFirst()) {
                            status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        }
                    }
                    if (status == DownloadManager.STATUS_SUCCESSFUL) {
                        stopProgressPolling();
                        updateDownloadId = -1;
                        installApk(target);
                        emitUpdateEvent("app:update-downloaded", null);
                        return;
                    }
                    stopProgressPolling();
                    updateDownloadId = -1;
                    Log.w(TAG, "更新包下载失败，status=" + status + "，候选 " + updateDownloadIndex);
                    // 依次尝试下一个代理节点，最后兜底原始 release 直连地址
                    if (updateDownloadIndex + 1 < updateDownloadUrls.size()) {
                        updateDownloadIndex++;
                        enqueueUpdateDownload(updateDownloadUrls.get(updateDownloadIndex));
                        return;
                    }
                    emitUpdateEvent("app:update-download-error", null);
                }
            };
            IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
            // DownloadManager 由 com.android.providers.downloads 进程发出完成广播，
            // Android 13+ 必须显式声明 RECEIVER_EXPORTED；onReceive 内以 downloadId 校验归属
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(downloadReceiver, filter);
            }
        }
    }

    private void installApk(File apk) {
        if (apk == null || !apk.isFile()) return;
        Uri uri = Uri.parse("content://" + FILE_PROVIDER + "/" + apk.getName());
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(intent);
        } catch (Exception e) {
            Log.w(TAG, "拉起安装失败: " + e.getMessage());
        }
    }

    private WebResourceResponse loadAsset(String path) {
        try {
            InputStream in = getAssets().open(path);
            return new WebResourceResponse(mimeOf(path), "utf-8", in);
        } catch (IOException e) {
            Log.w(TAG, "资源缺失: " + path);
            return new WebResourceResponse("text/plain", "utf-8", 404,
                    "Not Found", new HashMap<String, String>(),
                    new ByteArrayInputStream("Asset not found".getBytes(StandardCharsets.UTF_8)));
        }
    }

    private static boolean isConfigRequest(Uri uri) {
        if (uri == null) return false;
        String path = uri.getPath();
        return path != null && path.toLowerCase(Locale.ROOT).endsWith("cabinhub-config.json");
    }

    /** 壳层转发远程配置 JSON，并补齐浏览器跨域校验所需的响应头 */
    private static WebResourceResponse fetchConfig(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            byte[] body = in == null ? new byte[0] : readAll(in);
            HashMap<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse("application/json", "utf-8", code,
                    conn.getResponseMessage() == null ? "" : conn.getResponseMessage(),
                    headers, new ByteArrayInputStream(body));
        } catch (Exception e) {
            Log.w(TAG, "远程配置读取失败: " + url + " -> " + e.getMessage());
            HashMap<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse("application/json", "utf-8", 502, "Bad Gateway",
                    headers, new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    private static String mimeOf(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".xml")) return "application/xml";
        return "application/octet-stream";
    }

    /** 遥控器 / 车机按键 keyCode -> Web 内核语义动作 */
    private static String mapRemoteAction(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER: return "select";
            case KeyEvent.KEYCODE_BACK: return "back";
            case KeyEvent.KEYCODE_HOME: return "home";
            case KeyEvent.KEYCODE_MENU: return "menu";
            case KeyEvent.KEYCODE_SEARCH: return "search";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "playPause";
            case KeyEvent.KEYCODE_PAGE_UP: return "pageUp";
            case KeyEvent.KEYCODE_PAGE_DOWN: return "pageDown";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        String action = mapRemoteAction(event.getKeyCode());
        if (action == null) return super.dispatchKeyEvent(event);

        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            boolean repeatable = "up".equals(action) || "down".equals(action)
                    || "left".equals(action) || "right".equals(action)
                    || "pageUp".equals(action) || "pageDown".equals(action);
            // 长按确定键/返回键时 Android 会连续派发 ACTION_DOWN，
            // 非导航动作只取首次按下，避免屏幕键盘一次输入多个字母或重复触发操作
            if (event.getRepeatCount() > 0 && !repeatable) return true;
            String js = "window.CabinHub&&window.CabinHub.bus.emit('input:action',"
                    + "{action:'" + action + "',source:'android-remote'});";
            webView.evaluateJavascript(js, null);
        }
        // 由壳层完全接管遥控器按键，避免 WebView 历史回退与页面路由双重返回
        return true;
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onStop() {
        // 切到导航/音乐等后台应用时暂停 WebView 定时器与合成，避免占用车机 CPU/内存
        if (webView != null) webView.onPause();
        super.onStop();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (webView == null) return;
        if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND
                || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW
                || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            try {
                webView.evaluateJavascript(
                        "window.CabinHub&&window.CabinHub.bus.emit('system:trim-memory',{level:" + level + "});",
                        null);
            } catch (Exception ignored) { /* WebView 可能已销毁 */ }
        }
    }

    @Override
    protected void onDestroy() {
        stopProgressPolling();
        updateProgressHandler.removeCallbacksAndMessages(null);
        if (downloadReceiver != null) {
            unregisterReceiver(downloadReceiver);
            downloadReceiver = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
