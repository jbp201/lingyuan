package com.lingyuan.workbench;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.CookieManagerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

/** This separate activity has no Capacitor runtime or JavaScript interface. */
public final class LoginActivity extends AppCompatActivity {
    private static final String HOST = "tonkenbyg.com";
    private static final String ORIGIN = "https://" + HOST;
    private static final String SIGN_IN = ORIGIN + "/sign-in";
    private static final String REFRESH_PATH = ORIGIN + "/api/user/auth/refresh";
    private static final String COOKIE = "new_api_refresh=";
    private static boolean directorySet;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView browser;
    private CookieManager cookies;
    private WebStorage storage;
    private boolean visible;
    private boolean closing;

    private static boolean station(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost())
            && (uri.getPort() == 443 || uri.getPort() == -1) && uri.getUserInfo() == null;
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        EdgeToEdge.enable(this);
        var bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        // :login runs in its own process. Never share its browsing storage with the local app.
        if (Build.VERSION.SDK_INT >= 28 && !directorySet) {
            WebView.setDataDirectorySuffix("lingyuan_login");
            directorySet = true;
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.GET_COOKIE_INFO)) {
            unavailable();
            return;
        }
        browser = new WebView(this);
        if (Build.VERSION.SDK_INT >= 28) {
            cookies = CookieManager.getInstance();
            storage = WebStorage.getInstance();
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.setProfile(browser, "lingyuan_login");
            cookies = WebViewCompat.getProfile(browser).getCookieManager();
            storage = WebViewCompat.getProfile(browser).getWebStorage();
        } else {
            unavailable();
            return;
        }
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(browser, false);
        WebSettings settings = browser.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSafeBrowsingEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        setupWindow();
        browser.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && !station(request.getUrl());
            }

            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                if (!station(Uri.parse(url))) view.stopLoading();
            }
        });
        storage.deleteAllData();
        cookies.removeAllCookies(ignored -> {
            if (!isFinishing() && !isDestroyed()) browser.loadUrl(SIGN_IN);
        });
    }

    private void unavailable() {
        setResult(Activity.RESULT_CANCELED, new Intent().putExtra("reason",
            "当前 WebView 不支持隔离登录，请更新 Android System WebView 或使用访问令牌。"));
        finish();
    }

    private void setupWindow() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(83, 73, 223));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            var padding = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        LinearLayout title = new LinearLayout(this);
        title.setGravity(Gravity.CENTER_VERTICAL);
        Button cancel = button("取消");
        cancel.setOnClickListener(view -> finish());
        title.addView(cancel);
        TextView site = new TextView(this);
        site.setText("灵元登录 · " + HOST);
        site.setTextSize(15);
        site.setTextColor(Color.WHITE);
        site.setGravity(Gravity.CENTER);
        title.addView(site, new LinearLayout.LayoutParams(0, -2, 1));
        Button reload = button("重试");
        reload.setOnClickListener(view -> browser.loadUrl(SIGN_IN));
        title.addView(reload);
        root.addView(title, new LinearLayout.LayoutParams(-1, -2));
        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new LinearLayout.LayoutParams(-1, 5));
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value == 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        root.addView(browser, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
    }

    private Button button(String label) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        return button;
    }

    static String refreshValue(String info) {
        if (!info.startsWith(COOKIE)) return null;
        String[] fields = info.split(";");
        boolean httpOnly = false;
        for (int i = 1; i < fields.length; i++) {
            String part = fields[i].trim();
            if (part.equalsIgnoreCase("HttpOnly")) httpOnly = true;
            if (part.regionMatches(true, 0, "Domain=", 0, 7)) {
                String domain = part.substring(7).trim();
                if (!HOST.equalsIgnoreCase(domain) && !("." + HOST).equalsIgnoreCase(domain)) return null;
            }
        }
        String value = fields[0].substring(COOKIE.length());
        return httpOnly && !value.isEmpty() && value.indexOf('\r') < 0 && value.indexOf('\n') < 0
            ? value : null;
    }

    private void checkSession() {
        if (!visible || closing || browser == null || cookies == null) return;
        String current = browser.getUrl();
        if (current != null && station(Uri.parse(current))
            && WebViewFeature.isFeatureSupported(WebViewFeature.GET_COOKIE_INFO)) {
            // Matching the actual refresh URL includes cookies scoped to / and to the auth path.
            for (String info : CookieManagerCompat.getCookieInfo(cookies, REFRESH_PATH)) {
                String value = refreshValue(info);
                if (value == null) continue;
                closing = true;
                browser.stopLoading();
                setResult(Activity.RESULT_OK, new Intent().putExtra("refresh", value));
                finish();
                return;
            }
        }
        ui.postDelayed(this::checkSession, 450);
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        checkSession();
    }

    @Override protected void onPause() {
        visible = false;
        ui.removeCallbacksAndMessages(null);
        super.onPause();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (browser != null) {
            browser.stopLoading();
            browser.clearHistory();
            if (browser.getParent() instanceof android.view.ViewGroup owner) owner.removeView(browser);
            browser.destroy();
        }
        if (cookies != null) cookies.removeAllCookies(null);
        if (storage != null) storage.deleteAllData();
        super.onDestroy();
    }
}
