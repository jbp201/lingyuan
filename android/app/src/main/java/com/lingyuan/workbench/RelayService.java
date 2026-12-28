package com.lingyuan.workbench;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.text.format.DateFormat;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.lang.ref.WeakReference;
import java.util.Date;
import java.util.concurrent.TimeUnit;
import java.util.function.LongConsumer;

/** A user-started window for the existing paired text-message channel. All state lives on the
 * main thread, in the same process as the bridge. No identities, content or schedule are saved. */
public final class RelayService extends Service {
    private static final String CHANNEL = "lingyuan-relay";
    private static final String STOP = "com.lingyuan.workbench.STOP_RELAY";
    // NoticeCenter allocates IDs strictly below this value.
    private static final int NOTIFICATION = Integer.MAX_VALUE;
    private static final long INTERVAL_MS = 12_000L;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static WeakReference<Session> starting = new WeakReference<>(null);
    private static long nextId;

    /** The bridge owns this object. A service start must match a live, explicit request. */
    static final class Session {
        private final Context app;
        private final LongConsumer events;
        private final RelayWatch watch;
        private final Runnable timeout = () -> fail("系统未能启动后台接力，请在前台重试。", "RELAY_START");
        private RelayService running;
        private PluginCall opening;
        private boolean background;
        private long id;
        private int minutes;

        Session(Context context, NativeTransport network, NoticeCenter notices, LongConsumer events) {
            this.app = context.getApplicationContext();
            this.events = events;
            watch = new RelayWatch(app, network, notices, this::stop);
        }

        void start(PluginCall call, int minutes) {
            if (opening != null || starting.get() != null || status() > 0) {
                call.reject("已有接力会话，请先停止再重新开启。", "BUSY");
                return;
            }
            try {
                // Tickets never enter a service intent, saved state or notification.
                watch.configure(call.getData().remove("sources"),
                    Boolean.TRUE.equals(call.getData().opt("allChannelsWatched")));
            } catch (IllegalArgumentException invalid) {
                watch.clear();
                call.reject("接力提醒信息无效，请刷新设备后重试。", "RELAY_SOURCE");
                return;
            }
            opening = call;
            this.minutes = minutes;
            id = ++nextId;
            try {
                NotificationManager manager = app.getSystemService(NotificationManager.class);
                var channel = new NotificationChannel(CHANNEL, app.getString(R.string.relay_title),
                    NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("显示跨设备对话接力的截止时间和停止按钮");
                manager.createNotificationChannel(channel);
                if (!notificationsAllowed(app)) {
                    fail("请在灵元的系统通知设置中允许“限时后台接力”。", "RELAY_CHANNEL");
                    return;
                }
                starting = new WeakReference<>(this);
                MAIN.postDelayed(timeout, 10_000L);
                app.startForegroundService(new Intent(app, RelayService.class).putExtra("id", id));
            } catch (RuntimeException blocked) {
                fail("系统未能启动后台接力，请在前台重试。", "RELAY_START");
            }
        }

        private PluginCall finishOpening() {
            MAIN.removeCallbacks(timeout);
            if (starting.get() == this) starting.clear();
            PluginCall call = opening;
            opening = null;
            return call;
        }

        private void fail(String message, String code) {
            watch.clear();
            PluginCall call = finishOpening();
            if (call != null) call.reject(message, code);
            if (running != null) running.end();
        }

        long status() {
            if (running != null && !running.valid()) running.end();
            return running == null ? 0 : running.until;
        }

        void background(boolean value) {
            if (background == value) return;
            background = value;
            watch.visibilityChanged();
            long until = status();
            if (value && until > 0) events.accept(until);
        }

        void acknowledge(long until, String channel, String cursor) {
            if (until > 0 && until == status()) watch.acknowledge(channel, cursor);
        }

        void stop() {
            if (opening != null) fail("已取消后台接力。", "CANCELLED");
            if (running != null) running.end();
        }
    }

    private WeakReference<Session> owner = new WeakReference<>(null);
    private final Runnable tick = this::pulse;
    private long id;
    private long until;
    private long elapsedDeadline;

    private static boolean notificationsAllowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && channel != null &&
            channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private Notification notification(long end, long requestId) {
        PendingIntent open = PendingIntent.getActivity(this, NOTIFICATION, HomeShortcuts.launch(this, "tasks"),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent stop = new Intent(this, RelayService.class).setAction(STOP).putExtra("id", requestId);
        PendingIntent cancel = PendingIntent.getService(this, NOTIFICATION, stop,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_CANCEL_CURRENT);
        String time = DateFormat.getTimeFormat(this).format(new Date(end));
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.lingyuan_symbol)
            .setContentTitle(getString(R.string.relay_title))
            .setContentText(getString(R.string.relay_detail, time))
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setSilent(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setWhen(end).setUsesChronometer(true).setChronometerCountDown(true)
            .setContentIntent(open)
            .setDeleteIntent(cancel)
            .addAction(0, getString(R.string.relay_stop), cancel)
            .build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        long request = intent == null ? 0 : intent.getLongExtra("id", 0);
        Session waiting = starting.get();
        if (intent != null && STOP.equals(intent.getAction())) {
            if (id == 0 || id == request) end();
        } else if (waiting != null && waiting.id == request && waiting.opening != null) {
            promote(waiting);
        } else if (id == 0) {
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    private void promote(Session session) {
        long duration = TimeUnit.MINUTES.toMillis(session.minutes);
        long end = System.currentTimeMillis() + duration;
        try {
            if (!notificationsAllowed(this)) throw new SecurityException();
            Notification status = notification(end, session.id);
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION, status, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            } else {
                startForeground(NOTIFICATION, status);
            }
        } catch (RuntimeException blocked) {
            session.fail("无法显示接力通知，请检查通知权限后在前台重试。", "RELAY_START");
            stopSelf();
            return;
        }
        owner = new WeakReference<>(session);
        id = session.id;
        until = end;
        elapsedDeadline = SystemClock.elapsedRealtime() + duration;
        session.running = this;
        session.watch.activate(until, elapsedDeadline);
        session.finishOpening().resolve(new JSObject().put("until", until));
        session.events.accept(until);
        MAIN.removeCallbacks(tick);
        MAIN.postDelayed(tick, INTERVAL_MS);
    }

    private long remaining() {
        // Include sleep, and never extend the session if the wall clock is turned back.
        return Math.min(until - System.currentTimeMillis(), elapsedDeadline - SystemClock.elapsedRealtime());
    }

    private boolean valid() {
        Session session = owner.get();
        if (session == null || session.running != this || remaining() <= 0) return false;
        try {
            return notificationsAllowed(this);
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    private void pulse() {
        Session session = owner.get();
        if (session == null || !valid()) {
            end();
            return;
        }
        if (session.background) session.events.accept(until);
        session.watch.tick(session.background);
        MAIN.postDelayed(tick, Math.min(INTERVAL_MS, remaining()));
    }

    private void detach() {
        MAIN.removeCallbacks(tick);
        Session session = owner.get();
        owner.clear();
        id = until = elapsedDeadline = 0;
        if (session != null && session.running == this) {
            session.running = null;
            session.watch.clear();
            session.events.accept(0);
        }
    }

    private void end() {
        detach();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        detach();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
