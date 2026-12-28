package com.lingyuan.workbench;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Local reminders. A tap can navigate, but it never approves, starts, or stops an operation. */
final class NoticeCenter {
    private static final String CHANNEL = "lingyuan-jobs";
    private static final String ROUTES = "pending.v1";
    private static final String EXTRA = "com.lingyuan.workbench.NOTICE_TICKET";
    private static final long LIFETIME = TimeUnit.DAYS.toMillis(2);
    private static final int MAX_NOTICES = 24;
    private static final Object GUARD = new Object();
    private final Context context;
    private final NotificationManager manager;
    private final DeviceVault vault;
    private final String action;

    NoticeCenter(Context context) {
        this.context = context.getApplicationContext();
        this.manager = context.getSystemService(NotificationManager.class);
        this.vault = DeviceVault.notificationRoutes(this.context);
        this.action = context.getPackageName() + ".OPEN_NOTICE";
        NotificationChannel channel = new NotificationChannel(CHANNEL,
            context.getString(R.string.notifications), NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("任务状态、待确认操作和设备接力提醒");
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }

    private record Target(String scope, String page, String thread) {
        static Target from(JSONObject data) {
            if (data == null) return null;
            String scope = data.optString("scope", "");
            String page = data.optString("page", "");
            String thread = data.optString("thread", "");
            String task = data.optString("taskId", "");
            if (scope.isEmpty() || scope.length() > 256) return null;
            return switch (page) {
                case "thread" -> thread.isEmpty() || thread.length() > 2048 ? null :
                    new Target(scope, page, thread);
                case "tasks", "link", "usage" -> new Target(scope, page, "");
                case "planner" -> task.isEmpty() || task.length() > 160 ? null :
                    new Target(scope, page, task);
                default -> null;
            };
        }

        JSObject json() {
            JSObject data = new JSObject().put("scope", scope).put("page", page);
            if (!thread.isEmpty()) data.put("planner".equals(page) ? "taskId" : "thread", thread);
            return data;
        }
    }

    private record Entry(String ticket, int id, long expires, String kind, Target target) {
        JSObject json() {
            return new JSObject().put("ticket", ticket).put("id", id).put("expires", expires)
                .put("kind", kind).put("target", target.json());
        }
    }

    private record Text(String title, String detail) {}

    // No app-provided text reaches NotificationManager, including on an unlocked screen.
    private static Text text(String kind) {
        return switch (kind) {
            case "review" -> new Text("有操作等待审核", "打开任务核对详情，再决定是否允许。");
            case "finished" -> new Text("任务已完成", "点击查看结果。");
            case "ended" -> new Text("任务已结束", "点击查看最新状态。");
            case "request" -> new Text("有新任务待接收", "打开任务中心查看请求。");
            case "pair" -> new Text("收到配对请求", "打开设备接力，核对设备后再确认。");
            case "inbox" -> new Text("设备接力有新内容", "打开收件箱查看。");
            case "budget" -> new Text("预算提醒", "打开灵元查看用量。");
            case "planner" -> new Text("日程提醒", "点击查看待办和日程安排。");
            default -> new Text("有新的动态", "打开灵元查看。");
        };
    }

    boolean runtimeGranted() {
        return Build.VERSION.SDK_INT < 33 ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean channelBlocked() {
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    boolean enabled() {
        return runtimeGranted() && manager.areNotificationsEnabled() && !channelBlocked();
    }

    // One private hint per channel. A tap opens the task center and lets the normal client receive.
    void relayMessage(String channel, long remaining) {
        if (!enabled() || remaining <= 0) return;
        PendingIntent open = PendingIntent.getActivity(context, Integer.MAX_VALUE, HomeShortcuts.launch(context, "tasks"),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        var notice = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.lingyuan_symbol)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText("配对设备有新消息，点此继续接收")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(remaining)
            .setContentIntent(open)
            .build();
        if (Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            manager.notify("relay-" + channel, 1, notice);
        }
    }

    void clearRelayMessage(String channel) {
        manager.cancel("relay-" + channel, 1);
    }

    Intent settings() {
        if (runtimeGranted() && manager.areNotificationsEnabled() && channelBlocked()) {
            return new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL);
        }
        return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
    }

    Intent appSettings() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", context.getPackageName(), null));
    }

    private List<Entry> entries() throws Exception {
        List<Entry> live = new ArrayList<>();
        String raw = vault.read(ROUTES);
        if (raw == null) return live;
        JSONArray stored = new JSONArray(raw);
        long now = System.currentTimeMillis();
        for (int i = 0; i < stored.length(); i++) {
            JSONObject item = stored.getJSONObject(i);
            Target target = Target.from(item.optJSONObject("target"));
            long expires = item.optLong("expires");
            if (expires <= now || target == null) continue;
            live.add(new Entry(item.getString("ticket"), item.getInt("id"), expires,
                item.getString("kind"), target));
        }
        return live;
    }

    private void persist(List<Entry> live) throws Exception {
        JSONArray saved = new JSONArray();
        for (Entry item : live) saved.put(item.json());
        vault.write(ROUTES, live.isEmpty() ? null : saved.toString());
    }

    private int allocate(List<Entry> live) {
        while (true) {
            int id = ThreadLocalRandom.current().nextInt(1, Integer.MAX_VALUE);
            if (live.stream().noneMatch(entry -> entry.id == id)) return id;
        }
    }

    void post(String kind, JSObject destination) throws Exception {
        if (!enabled()) throw new SecurityException("Notification permission unavailable");
        Text copy = text(kind);
        Target target = Target.from(destination);
        if (destination != null && target == null) return;
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        synchronized (GUARD) {
            List<Entry> live = entries();
            int id = allocate(live);
            if (target != null) {
                // A task completion supersedes its previous approval prompt on the same account.
                for (Entry old : live) {
                    if (old.target.equals(target) && ("thread".equals(target.page) || old.kind.equals(kind))) {
                        id = old.id;
                        break;
                    }
                }
                int slot = id;
                live.removeIf(entry -> entry.id == slot);
                while (live.size() >= MAX_NOTICES) manager.cancel(live.remove(0).id);
                String ticket = UUID.randomUUID().toString();
                live.add(new Entry(ticket, id, System.currentTimeMillis() + LIFETIME, kind, target));
                persist(live);
                open.setAction(action).putExtra(EXTRA, ticket);
            }
            PendingIntent tap = PendingIntent.getActivity(context, id, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_CANCEL_CURRENT);
            var publicCopy = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.lingyuan_symbol)
                .setContentTitle(context.getString(R.string.app_name))
                .setContentText("有新的工作动态。").build();
            var notification = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.lingyuan_symbol)
                .setContentTitle(copy.title)
                .setContentText(copy.detail)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(publicCopy)
                .setContentIntent(tap)
                .setTimeoutAfter(LIFETIME)
                .setAutoCancel(true)
                .build();
            if (Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                manager.notify(id, notification);
            }
        }
    }

    String ticket(Intent intent) {
        if (!action.equals(intent.getAction()) || intent.getData() != null ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        try {
            String value = intent.getStringExtra(EXTRA);
            intent.removeExtra(EXTRA);
            return value != null && value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}") ? value : null;
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    // Only a valid one-time reference to this installation's encrypted records may open a target.
    // Never take page, scope or thread IDs from activity extras or a supplied URI.
    JSObject consume(String ticket) throws Exception {
        synchronized (GUARD) {
            List<Entry> live = entries();
            for (int i = 0; i < live.size(); i++) {
                Entry entry = live.get(i);
                if (!entry.ticket.equals(ticket)) continue;
                live.remove(i);
                persist(live);
                manager.cancel(entry.id);
                return entry.target.json();
            }
        }
        return null;
    }
}
