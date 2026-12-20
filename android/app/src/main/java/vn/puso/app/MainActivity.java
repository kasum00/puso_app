package vn.puso.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Vo WebView mo PUSO dang chay tren laptop (https://IP:8443).
 *
 * So voi ban 1.0.1:
 *  - Khong con tin moi chung chi SSL. Chi tin dung may chu da cau hinh, va ghim dau van tay chung chi (SHA-256) sau khi nguoi dung xac nhan lan dau.
 *  - Khong debuggable, tat cleartext, tat file access, chan mixed content.
 *  - Doi mang wifi: bao loi co nut "Doi dia chi", giu tab dang mo bang nut Thu lai.
 *  - Camera/micro/vi tri chi cap cho dung may chu PUSO.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "puso";
    private static final String KEY_URL = "KEY_URL";
    private static final String DEFAULT_URL = "https://192.168.1.23:8443";
    private static final int DEFAULT_PORT = 8443;
    /** Ban offline: giao dien nam trong assets/www, phuc vu qua dia chi ao nay (khong di ra mang). */
    private static final String OFFLINE_HOST = "puso.local";
    private static final String OFFLINE_URL = "https://" + OFFLINE_HOST + "/index.html";
    private static final String KEY_MANUAL = "KEY_MANUAL";
    /** Tep server.json (nhanh android-apk) chua dia chi cong khai hien tai cua PUSO; APK tu doc de giam khao khong phai go dia chi. */
    private static final String CONFIG_URL = "https://raw.githubusercontent.com/kasum00/puso_app/android-apk/server.json";
    private static final int REQ_FILE = 11;
    private static final int REQ_PERMS = 12;
    private static final int REQ_GEO = 13;

    private WebView web;
    private SharedPreferences prefs;

    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingWebPermission;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;

    private boolean problemShowing;
    private boolean sslDialogShowing;
    private final List<SslErrorHandler> sslWaiting = new ArrayList<>();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setTextZoom(100); // app tu quan ly co chu, khong nhan doi theo co chu he thong

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (BuildConfig.OFFLINE) {
            web.loadUrl(OFFLINE_URL);
        } else if (prefs.getString(KEY_URL, null) == null) {
            fetchRemoteUrl(true);
        } else {
            web.loadUrl(serverUrl());
            if (!prefs.getBoolean(KEY_MANUAL, false)) fetchRemoteUrl(false);
        }
    }

    /** Doc server.json; chi nhan dia chi https cua Cloudflare Tunnel. first=true: chua co dia chi nao, that bai thi hoi nguoi dung. */
    private void fetchRemoteUrl(final boolean first) {
        new Thread(() -> {
            String found = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(CONFIG_URL + "?t=" + System.currentTimeMillis()).openConnection();
                c.setConnectTimeout(5000);
                c.setReadTimeout(5000);
                c.setUseCaches(false);
                BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
                r.close();
                String u = new JSONObject(sb.toString()).optString("url", "");
                Uri uri = Uri.parse(u);
                if ("https".equals(uri.getScheme()) && uri.getHost() != null && uri.getHost().toLowerCase(Locale.ROOT).endsWith(".trycloudflare.com")) {
                    found = "https://" + uri.getHost().toLowerCase(Locale.ROOT);
                }
            } catch (Exception ignored) {
                // khong co mang hoac khong doc duoc: dung dia chi da luu
            }
            final String url = found;
            runOnUiThread(() -> {
                if (isFinishing()) return;
                if (url != null && !url.equals(prefs.getString(KEY_URL, null))) {
                    prefs.edit().putString(KEY_URL, url).putBoolean(KEY_MANUAL, false).apply();
                    web.loadUrl(url);
                } else if (url == null && first) {
                    askServer(true);
                } else if (url != null && first) {
                    web.loadUrl(url);
                }
            });
        }).start();
    }

    // ---------------------------------------------------------------- may chu

    private String serverUrl() {
        return prefs.getString(KEY_URL, DEFAULT_URL);
    }

    private String serverHost() {
        if (BuildConfig.OFFLINE) return OFFLINE_HOST;
        String h = Uri.parse(serverUrl()).getHost();
        return h == null ? "" : h.toLowerCase(Locale.ROOT);
    }

    private boolean isServerHost(String host) {
        return host != null && host.toLowerCase(Locale.ROOT).equals(serverHost());
    }

    /** "192.168.1.5" / "192.168.1.5:9000" / "https://may.local" -> "https://host:port" (luon https). Tra null neu khong hop le. */
    static String normalise(String raw) {
        if (raw == null) return null;
        String t = raw.trim();
        if (t.isEmpty()) return null;
        if (t.startsWith("http://")) t = t.substring(7);
        else if (t.startsWith("https://")) t = t.substring(8);
        int slash = t.indexOf('/');
        if (slash >= 0) t = t.substring(0, slash);
        if (t.isEmpty() || t.contains(" ")) return null;
        String host = t;
        int port = DEFAULT_PORT;
        int colon = t.lastIndexOf(':');
        boolean ip = host.matches("[0-9.]+") || host.matches("[0-9.]+:.*");
        if (!ip && colon < 0) port = 443;
        if (colon >= 0) {
            host = t.substring(0, colon);
            try {
                port = Integer.parseInt(t.substring(colon + 1));
            } catch (NumberFormatException e) {
                return null;
            }
            if (port < 1 || port > 65535) return null;
        }
        if (host.isEmpty()) return null;
        return port == 443 ? "https://" + host : "https://" + host + ":" + port;
    }

    private void askServer(final boolean first) {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(serverUrl());
        input.setSelection(input.getText().length());

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int pad = (int) (20 * dm.density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad / 2, pad, 0);
        TextView hint = new TextView(this);
        hint.setText("Không tự lấy được địa chỉ PUSO (có thể điện thoại đang ngoại tuyến). "
                + "Nếu dùng trong mạng nội bộ, nhập IP laptop, ví dụ 192.168.1.23 (hoặc https://192.168.1.23:8443). "
                + "Nếu có địa chỉ https công khai, dán vào đây.");
        box.addView(hint);
        box.addView(input);

        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle("Địa chỉ máy chủ PUSO")
                .setView(box)
                .setCancelable(!first)
                .setPositiveButton("Kết nối", null);
        if (!first) b.setNegativeButton("Hủy", null);
        final AlertDialog d = b.create();
        d.setOnShowListener(di -> d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String url = normalise(input.getText().toString());
            if (url == null) {
                Toast.makeText(this, "Địa chỉ không hợp lệ", Toast.LENGTH_SHORT).show();
                return; // giu hop thoai de nhap lai
            }
            prefs.edit().putString(KEY_URL, url).putBoolean(KEY_MANUAL, true).apply();
            d.dismiss();
            web.loadUrl(url);
        }));
        d.show();
    }

    // ---------------------------------------------------------- WebViewClient

    private static String mime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    /** Phuc vu giao dien offline tu assets/www; duong dan khong co tep (route cua app) -> index.html. */
    private WebResourceResponse offlineAsset(Uri u) {
        String path = u.getPath() == null ? "" : u.getPath();
        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || path.contains("..")) path = "index.html";
        try {
            InputStream in;
            try {
                in = getAssets().open("www/" + path);
            } catch (IOException e) {
                if (path.lastIndexOf('.') > path.lastIndexOf('/')) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new java.util.HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
                }
                path = "index.html";
                in = getAssets().open("www/index.html");
            }
            String m = mime(path);
            boolean text = m.startsWith("text/") || m.contains("javascript") || m.contains("json") || m.contains("svg");
            return new WebResourceResponse(m, text ? "utf-8" : null, in);
        } catch (IOException e) {
            return null;
        }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (BuildConfig.OFFLINE && "https".equals(u.getScheme()) && OFFLINE_HOST.equalsIgnoreCase(u.getHost())) return offlineAsset(u);
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            String scheme = u.getScheme();
            boolean isWeb = "https".equals(scheme) || "http".equals(scheme);
            if (isWeb && isServerHost(u.getHost())) return false; // o lai trong app
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u)); // lien ket ngoai, mailto:, tel: -> app khac
            } catch (Exception ignored) {
                // khong co app xu ly
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showProblem();
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            String host = Uri.parse(error.getUrl()).getHost();
            if (!isServerHost(host)) {
                handler.cancel(); // chi tin chung chi tu ky cua dung may chu da cau hinh
                return;
            }
            String fp = fingerprint(error);
            if (fp == null) { // Android < 10 khong doc duoc chung chi: chi dua vao kiem tra host
                handler.proceed();
                return;
            }
            String pinned = prefs.getString("pin_" + serverHost(), null);
            if (pinned != null && pinned.equals(fp)) {
                handler.proceed();
                return;
            }
            sslWaiting.add(handler);
            if (!sslDialogShowing) askTrust(fp, pinned != null);
        }
    }

    private static String fingerprint(SslError error) {
        if (Build.VERSION.SDK_INT < 29) return null;
        try {
            SslCertificate cert = error.getCertificate();
            X509Certificate x = cert == null ? null : cert.getX509Certificate();
            if (x == null) return null;
            byte[] dig = MessageDigest.getInstance("SHA-256").digest(x.getEncoded());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < dig.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format("%02X", dig[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private void askTrust(final String fp, boolean changed) {
        sslDialogShowing = true;
        String msg = (changed
                ? "CHỨNG CHỈ CỦA MÁY CHỦ ĐÃ THAY ĐỔI. Chỉ tin nếu bạn vừa xóa dữ liệu hoặc cài lại PUSO trên laptop.\n\n"
                : "Lần đầu kết nối tới máy chủ PUSO này. Hãy so dấu vân tay bên dưới với chứng chỉ trên laptop nếu cần.\n\n")
                + "Máy chủ: " + serverHost() + "\nSHA-256:\n" + fp;
        new AlertDialog.Builder(this)
                .setTitle(changed ? "Chứng chỉ đã đổi" : "Tin tưởng máy chủ này?")
                .setMessage(msg)
                .setCancelable(false)
                .setPositiveButton("Tin tưởng", (d, w) -> {
                    prefs.edit().putString("pin_" + serverHost(), fp).apply();
                    finishTrust(true);
                })
                .setNegativeButton("Không", (d, w) -> finishTrust(false))
                .show();
    }

    private void finishTrust(boolean ok) {
        sslDialogShowing = false;
        for (SslErrorHandler h : sslWaiting) {
            if (ok) h.proceed(); else h.cancel();
        }
        sslWaiting.clear();
    }

    private void showProblem() {
        if (problemShowing) return;
        problemShowing = true;
        new AlertDialog.Builder(this)
                .setTitle("Không kết nối được PUSO")
                .setMessage("Không có kết nối Internet hoặc máy chủ PUSO chưa bật. Khi ngoại tuyến, PUSO AI không hoạt động. "
                        + "Hãy bật mạng rồi chọn Thử lại. Nếu dùng mạng nội bộ và IP laptop đã đổi, chọn Đổi địa chỉ.\n\nĐịa chỉ hiện tại: " + serverUrl())
                .setCancelable(false)
                .setPositiveButton("Thử lại", (d, w) -> {
                    problemShowing = false;
                    web.loadUrl(serverUrl());
                })
                .setNeutralButton("Đổi địa chỉ", (d, w) -> {
                    problemShowing = false;
                    askServer(false);
                })
                .setNegativeButton("Thoát", (d, w) -> finish())
                .show();
    }

    // ------------------------------------------------------ WebChromeClient

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), REQ_FILE);
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> {
                if (!isServerHost(request.getOrigin().getHost())) {
                    request.deny();
                    return;
                }
                List<String> need = runtimePermissions(request.getResources());
                if (need.isEmpty()) {
                    request.deny();
                    return;
                }
                String[] perms = need.toArray(new String[0]);
                if (hasAll(perms)) {
                    request.grant(request.getResources());
                } else {
                    if (pendingWebPermission != null) pendingWebPermission.deny();
                    pendingWebPermission = request;
                    requestPermissions(perms, REQ_PERMS);
                }
            });
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!isServerHost(Uri.parse(origin).getHost())) {
                callback.invoke(origin, false, false);
                return;
            }
            String[] perms = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
            if (checkSelfPermission(perms[0]) == PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(perms[1]) == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false);
            } else {
                pendingGeoOrigin = origin;
                pendingGeoCallback = callback;
                requestPermissions(perms, REQ_GEO);
            }
        }
    }

    private static List<String> runtimePermissions(String[] resources) {
        List<String> out = new ArrayList<>();
        for (String r : resources) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) out.add(Manifest.permission.CAMERA);
            else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) out.add(Manifest.permission.RECORD_AUDIO);
        }
        return out;
    }

    private boolean hasAll(String[] perms) {
        for (String p : perms) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    private static boolean allGranted(int[] results) {
        if (results.length == 0) return false;
        for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQ_PERMS && pendingWebPermission != null) {
            if (allGranted(results)) pendingWebPermission.grant(pendingWebPermission.getResources());
            else pendingWebPermission.deny();
            pendingWebPermission = null;
        } else if (requestCode == REQ_GEO && pendingGeoCallback != null) {
            boolean any = false;
            for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) any = true;
            pendingGeoCallback.invoke(pendingGeoOrigin, any, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    // ------------------------------------------------------------- nut Back

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            event.startTracking();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    /** Giu nut Back = doi dia chi may chu. */
    @Override
    public boolean onKeyLongPress(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            askServer(false);
            return true;
        }
        return super.onKeyLongPress(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && event.isTracking() && !event.isCanceled()) {
            if (web.canGoBack()) web.goBack(); else finish();
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }
}
