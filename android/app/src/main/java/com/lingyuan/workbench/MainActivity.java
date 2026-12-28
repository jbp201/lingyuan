package com.lingyuan.workbench;

import android.os.Build;
import android.os.Bundle;
import android.content.ComponentCallbacks2;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level < ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN || getBridge() == null) return;
        var handle = getBridge().getPlugin("Lingyuan");
        if (handle != null && handle.getInstance() instanceof LingyuanPlugin plugin) plugin.trimIdle();
    }

    @Override protected void onCreate(Bundle state) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(LingyuanPlugin.class);
        super.onCreate(state);
        // Keep task-switcher thumbnails private without disabling user-initiated screenshots.
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        EdgeToEdge.enable(this);
        if (getBridge() == null) return;
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        getWindow().getDecorView().post(() -> HomeShortcuts.install(this));
    }
}
