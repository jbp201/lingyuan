package com.lingyuan.workbench;

import android.content.ComponentCallbacks2;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    private LingyuanPlugin mobile() {
        if (getBridge() == null) return null;
        var handle = getBridge().getPlugin("Lingyuan");
        return handle != null && handle.getInstance() instanceof LingyuanPlugin plugin ? plugin : null;
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level < ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) return;
        LingyuanPlugin plugin = mobile();
        if (plugin != null) plugin.trimIdle();
    }

    @Override protected void onCreate(Bundle state) {
        SplashScreen.installSplashScreen(this);
        // BridgeActivity dispatches getIntent() during onCreate. When restoring a killed singleTask,
        // this is the original launch, even if a notification or a later share woke the task.
        // Android delivers the new action separately through onNewIntent, including repeat opens.
        if (state != null) setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN));
        registerPlugin(LingyuanPlugin.class);
        registerPlugin(RecordingPlugin.class);
        registerPlugin(ReadAloudPlugin.class);
        super.onCreate(state);
        // Keep task-switcher thumbnails private without disabling user-initiated screenshots.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        EdgeToEdge.enable(this);
        if (getBridge() == null) return;
        var webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        webView.addOnLayoutChangeListener((view, l, t, r, b, oldL, oldT, oldR, oldB) -> publishWindow());
        getWindow().getDecorView().post(() -> HomeShortcuts.install(this));
    }

    private void publishWindow() {
        if (isDestroyed()) return;
        var plugin = mobile();
        if (plugin == null) return;
        var insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
        boolean keyboard = insets != null && insets.isVisible(WindowInsetsCompat.Type.ime())
            && insets.getInsets(WindowInsetsCompat.Type.ime()).bottom > 0;
        plugin.windowChanged(keyboard, isInMultiWindowMode());
    }

    private void refreshWindow() {
        var decor = getWindow().getDecorView();
        // Capacitor SystemBars owns IME and cutout padding. Request a fresh dispatch instead of
        // applying a second keyboard offset when the app moves between differently sized windows.
        ViewCompat.requestApplyInsets(decor);
        decor.postOnAnimation(this::publishWindow);
    }

    @Override protected void onPostResume() {
        super.onPostResume();
        refreshWindow();
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        refreshWindow();
    }

    @Override public void onMultiWindowModeChanged(boolean multi, Configuration config) {
        super.onMultiWindowModeChanged(multi, config);
        refreshWindow();
    }
}
