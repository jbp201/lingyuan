package com.lingyuan.workbench;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override protected void onCreate(Bundle state) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(LingyuanPlugin.class);
        super.onCreate(state);
        EdgeToEdge.enable(this);
        if (getBridge() == null) return;
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
    }
}
