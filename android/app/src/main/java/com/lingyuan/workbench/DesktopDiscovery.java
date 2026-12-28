package com.lingyuan.workbench;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A short, read-only NSD scan. Announcements never establish trust or start pairing. */
final class DesktopDiscovery implements NsdManager.DiscoveryListener {
    private final NsdManager nsd;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, JSObject> hosts = new LinkedHashMap<>();
    private final ArrayDeque<NsdServiceInfo> candidates = new ArrayDeque<>();
    private final PluginCall call;
    private final Runnable done;
    private boolean finished;
    private boolean resolving;

    DesktopDiscovery(Context context, PluginCall call, Runnable done) {
        this.nsd = context.getSystemService(NsdManager.class);
        this.call = call;
        this.done = done;
    }

    void start() {
        try {
            nsd.discoverServices("_lingyuan._tcp.", NsdManager.PROTOCOL_DNS_SD, this);
            main.postDelayed(() -> finish(false), 4200);
        } catch (RuntimeException error) {
            finish(true);
        }
    }

    void finish(boolean failed) {
        if (finished) return;
        finished = true;
        main.removeCallbacksAndMessages(null);
        candidates.clear();
        try {
            nsd.stopServiceDiscovery(this);
        } catch (RuntimeException ignored) {
            // Android may already have ended discovery upon network loss.
        }
        done.run();
        if (failed) call.reject("无法发现附近的电脑，请检查局域网权限或手动输入地址。", "DISCOVERY");
        else call.resolve(new JSObject().put("hosts", new JSArray(hosts.values())));
    }

    @Override public void onDiscoveryStarted(String type) {}
    @Override public void onDiscoveryStopped(String type) {}
    @Override public void onStopDiscoveryFailed(String type, int error) {}

    @Override public void onStartDiscoveryFailed(String type, int error) {
        main.post(() -> finish(true));
    }

    @Override public void onServiceFound(NsdServiceInfo info) {
        main.post(() -> {
            if (!finished) {
                candidates.add(info);
                resolveNext();
            }
        });
    }

    @Override public void onServiceLost(NsdServiceInfo info) {
        main.post(() -> hosts.remove(info.getServiceName()));
    }

    @SuppressWarnings("deprecation")
    private void resolveNext() {
        if (finished || resolving || candidates.isEmpty()) return;
        resolving = true;
        // Older Android releases support a single outstanding service resolution.
        try {
            nsd.resolveService(candidates.remove(), new NsdManager.ResolveListener() {
                @Override public void onResolveFailed(NsdServiceInfo info, int code) {
                    main.post(() -> resolved(null));
                }
                @Override public void onServiceResolved(NsdServiceInfo info) {
                    main.post(() -> resolved(info));
                }
            });
        } catch (RuntimeException error) {
            main.post(() -> resolved(null));
        }
    }

    @SuppressWarnings("deprecation")
    private void resolved(NsdServiceInfo info) {
        if (finished) return;
        resolving = false;
        if (info != null && info.getPort() > 0 && info.getPort() <= 65535) {
            List<InetAddress> addresses = Build.VERSION.SDK_INT >= 34
                ? info.getHostAddresses() : Collections.singletonList(info.getHost());
            for (InetAddress address : addresses) {
                if (address == null || !NetworkTarget.isLocal(address.getHostAddress())) continue;
                String name = info.getServiceName();
                JSObject host = new JSObject().put("name", name)
                    .put("host", address.getHostAddress()).put("port", info.getPort());
                byte[] id = info.getAttributes().get("id");
                if (id != null) host.put("id", new String(id, StandardCharsets.UTF_8));
                hosts.put(name, host);
                break;
            }
        }
        resolveNext();
    }
}
