package com.lingyuan.workbench;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** If the hidden WebView stops acknowledging messages, check only the inbound cursor. The
 * ordinary client is still the sole consumer of content and the only owner of delivery state. */
final class RelayWatch {
    private static final long GRACE_MS = 24_000L;
    private static final long REMINDER_INTERVAL_MS = 60_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context context;
    private final NativeTransport network;
    private final NoticeCenter notices;
    private final Runnable allRevoked;
    private final List<Source> sources = new ArrayList<>(2);
    private boolean completeCoverage;
    private long until;
    private long elapsedDeadline;

    RelayWatch(Context context, NativeTransport network, NoticeCenter notices, Runnable allRevoked) {
        this.context = context.getApplicationContext();
        this.network = network;
        this.notices = notices;
        this.allRevoked = allRevoked;
    }

    private static BigInteger cursor(Object raw) {
        return raw instanceof String value && value.matches("[0-9]{1,64}") ? new BigInteger(value) : null;
    }

    static BigInteger statusCursor(boolean lan, String data) throws JSONException {
        JSONObject result = new JSONObject(data);
        if (!lan) {
            if (!Boolean.TRUE.equals(result.opt("success"))) return null;
            result = result.getJSONObject("data");
        }
        return cursor(result.opt("cursor"));
    }

    void configure(Object raw, boolean allChannelsWatched) {
        clear();
        if (raw == null || raw == JSONObject.NULL) return;
        if (!(raw instanceof JSONArray items) || items.length() > 2) throw new IllegalArgumentException();
        for (int i = 0; i < items.length(); i++) {
            JSONObject data = items.optJSONObject(i);
            if (data == null) throw new IllegalArgumentException();
            String channel = data.optString("channel", "");
            if (sources.stream().anyMatch(item -> item.channel.equals(channel))) throw new IllegalArgumentException();
            sources.add(new Source(channel, data));
        }
        // A WebView-only channel may still be available even if every native grant is revoked.
        completeCoverage = allChannelsWatched && !sources.isEmpty();
    }

    void activate(long until, long elapsedDeadline) {
        this.until = until;
        this.elapsedDeadline = elapsedDeadline;
    }

    void visibilityChanged() {
        for (Source source : sources) {
            source.cancel();
            source.lastAck = SystemClock.elapsedRealtime();
        }
    }

    void acknowledge(String channel, String raw) {
        BigInteger received = cursor(raw);
        if (received == null) return;
        for (Source source : sources) {
            if (!source.channel.equals(channel) || source.ticket == null) continue;
            source.cancel();
            source.lastAck = SystemClock.elapsedRealtime();
            if (received.compareTo(source.latest) >= 0) {
                source.latest = received;
                source.dismiss();
            }
        }
    }

    void tick(boolean background) {
        for (Source source : sources) {
            if (source.ticket == null) continue;
            if (source.remaining() <= 0) source.close();
            else if (background) source.check();
        }
    }

    void clear() {
        completeCoverage = false;
        for (Source source : sources) source.close();
        sources.clear();
        until = elapsedDeadline = 0;
    }

    private final class Source {
        final String channel;
        final boolean lan;
        final String host;
        final int port;
        final String pin;
        final long expires;
        char[] ticket;
        BigInteger latest;
        long lastAck = SystemClock.elapsedRealtime();
        long lastReminder;
        boolean notified;
        boolean revoked;
        int generation;
        Runnable abort;

        Source(String channel, JSONObject data) {
            this.channel = channel;
            lan = "lan".equals(channel);
            latest = cursor(data.opt("cursor"));
            if ((!lan && !"account".equals(channel)) || latest == null ||
                    !(data.opt("ticket") instanceof String value) || !value.matches("[A-Za-z0-9_-]{43}") ||
                    !(data.opt("expires") instanceof Number end) || end.doubleValue() != end.longValue() ||
                    end.longValue() <= 0) throw new IllegalArgumentException();
            expires = end.longValue();
            host = lan ? data.optString("host", "") : null;
            pin = lan ? data.optString("pin", "") : null;
            Object rawPort = data.opt("port");
            port = rawPort instanceof Number n && n.doubleValue() == n.intValue() ? n.intValue() : 0;
            if (lan && (!NetworkTarget.isLocal(host) || port < 1 || port > 65535 ||
                    !pin.matches("[0-9a-f]{64}"))) throw new IllegalArgumentException();
            ticket = value.toCharArray();
        }

        long remaining() {
            return Math.min(Math.min(expires, until) - System.currentTimeMillis(),
                elapsedDeadline - SystemClock.elapsedRealtime());
        }

        void check() {
            long now = SystemClock.elapsedRealtime();
            if (abort != null || now - lastAck < GRACE_MS ||
                    (lastReminder != 0 && now - lastReminder < REMINDER_INTERVAL_MS)) return;
            // A background probe must never launch the local network permission dialog.
            if (lan && Build.VERSION.SDK_INT >= 37 && context.checkSelfPermission(
                    "android.permission.ACCESS_LOCAL_NETWORK") != PackageManager.PERMISSION_GRANTED) return;
            int request = ++generation;
            NetworkTarget target = new NetworkTarget(lan, host, port, pin, ticket);
            abort = network.checkRelay(target, (code, data) -> main.post(() -> finish(request, code, data)));
        }

        void finish(int request, int code, String data) {
            if (request != generation || ticket == null) return;
            abort = null;
            if (code == 401 || code == 403 || code == 410) {
                revoked = true;
                close();
                if (completeCoverage && sources.stream().allMatch(item -> item.revoked)) allRevoked.run();
                return;
            }
            if (remaining() <= 0) {
                close();
                return;
            }
            if (code != 200 || data == null) return;
            try {
                BigInteger incoming = statusCursor(lan, data);
                if (incoming == null || incoming.compareTo(latest) <= 0) return;
                latest = incoming;
                notices.relayMessage(channel, remaining());
                lastReminder = SystemClock.elapsedRealtime();
                notified = true;
            } catch (JSONException | RuntimeException unavailable) {
                // Invalid status or a permission revoked while this request was in flight.
            }
        }

        void cancel() {
            generation++;
            if (abort != null) abort.run();
            abort = null;
        }

        void dismiss() {
            if (notified) {
                try {
                    notices.clearRelayMessage(channel);
                } catch (RuntimeException unavailable) {
                    // Notification service failure must not prevent releasing other tickets.
                }
            }
            notified = false;
        }

        void close() {
            cancel();
            if (ticket != null) Arrays.fill(ticket, (char) 0);
            ticket = null;
            dismiss();
        }
    }
}
