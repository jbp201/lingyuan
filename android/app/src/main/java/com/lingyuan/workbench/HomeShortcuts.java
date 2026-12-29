package com.lingyuan.workbench;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** These shortcuts navigate only. Neither capture nor an outbound message starts on launch. */
final class HomeShortcuts {
    static final String NOTE = "note";
    private static final String PREFIX = "delivery.";
    private static final String CATEGORY = "com.lingyuan.workbench.category.PAIRED_DEVICE";
    private record Action(String key, int title, int icon) {}
    private static final Action[] ACTIONS = {
        new Action("compose", R.string.shortcut_compose, R.drawable.ly_compose),
        new Action("tasks", R.string.shortcut_tasks, R.drawable.ly_tasks),
        new Action("scan", R.string.shortcut_scan, R.drawable.ly_scan),
        new Action("link", R.string.shortcut_link, R.drawable.ly_link)
    };

    private static String actionName(Context context, String key) {
        return context.getPackageName() + ".shortcut." + key;
    }

    static Intent launch(Context context, String key) {
        return new Intent(context, MainActivity.class)
            .setAction(actionName(context, key))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    static String destination(Context context, Intent intent) {
        // The widget has a note button without displacing device handoff on four-slot launchers.
        if (actionName(context, NOTE).equals(intent.getAction())) return NOTE;
        for (Action action : ACTIONS) {
            if (actionName(context, action.key()).equals(intent.getAction())) return action.key();
        }
        return null;
    }

    // A sender can supply arbitrary extras. This is only an opaque hint for the confirmation UI.
    static String recipient(Intent intent) {
        if (Build.VERSION.SDK_INT < 29 ||
                !(Intent.ACTION_SEND.equals(intent.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()))) {
            return null;
        }
        try {
            String key = intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID);
            if (key == null || !key.startsWith(PREFIX)) return null;
            return key.length() == PREFIX.length() + 36 ? key.substring(PREFIX.length()) : "expired";
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    static String quickTarget(Context context, String token) {
        if (Build.VERSION.SDK_INT < 29) return "unsupported";
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        if (manager == null) return "unsupported";
        try {
            String id = token != null && token.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
                ? PREFIX + token : null;
            boolean room = manager.getMaxShortcutCountPerActivity() > ACTIONS.length;
            List<ShortcutInfo> current = manager.getDynamicShortcuts();
            List<ShortcutInfo> known;
            if (Build.VERSION.SDK_INT >= 30) {
                known = manager.getShortcuts(ShortcutManager.FLAG_MATCH_DYNAMIC |
                    ShortcutManager.FLAG_MATCH_PINNED | ShortcutManager.FLAG_MATCH_CACHED);
            } else {
                known = new ArrayList<>(current);
                known.addAll(manager.getPinnedShortcuts());
            }
            List<String> retired = new ArrayList<>();
            for (var entry : known) {
                String old = entry.getId();
                if (old.startsWith(PREFIX) && (!room || !old.equals(id)) && !retired.contains(old)) retired.add(old);
            }
            if (!retired.isEmpty()) {
                manager.disableShortcuts(retired, context.getString(R.string.shortcut_retired));
                if (Build.VERSION.SDK_INT >= 30) manager.removeLongLivedShortcuts(retired);
            }
            if (!room) return "unsupported";
            if (id == null) return "off";
            if (current.stream().anyMatch(s -> s.getId().equals(id) && s.isEnabled())) return "enabled";
            if (manager.isRateLimitingActive()) return "limited";
            // Keep all four navigation actions. Never push a shortcut that can evict an existing one.
            var builder = new ShortcutInfo.Builder(context, id)
                .setShortLabel(context.getString(R.string.shortcut_recipient))
                .setIcon(Icon.createWithResource(context, R.drawable.ly_link))
                .setIntent(launch(context, "link"))
                .setCategories(Collections.singleton(CATEGORY))
                .setRank(ACTIONS.length);
            if (Build.VERSION.SDK_INT >= 30) builder.setLongLived(true);
            if (!manager.addDynamicShortcuts(Collections.singletonList(builder.build()))) return "limited";
            return manager.getDynamicShortcuts().stream().anyMatch(s -> s.getId().equals(id) && s.isEnabled())
                ? "enabled" : "unsupported";
        } catch (RuntimeException unavailable) {
            return "unsupported";
        }
    }

    static void install(Context context) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        if (manager == null) return;
        try {
            int count = Math.min(ACTIONS.length, manager.getMaxShortcutCountPerActivity());
            if (count == 0 || manager.isRateLimitingActive()) return;
            List<ShortcutInfo> existing = manager.getDynamicShortcuts();
            boolean changed = false;
            List<ShortcutInfo> shortcuts = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                Action action = ACTIONS[i];
                String label = context.getString(action.title());
                int rank = i;
                changed |= existing.stream().noneMatch(item -> item.getId().equals(action.key())
                    && label.contentEquals(item.getShortLabel()) && item.getRank() == rank);
                shortcuts.add(new ShortcutInfo.Builder(context, action.key())
                    .setShortLabel(label)
                    .setIcon(Icon.createWithResource(context, action.icon()))
                    .setIntent(launch(context, action.key()))
                    .setRank(i)
                    .build());
            }
            if (changed) manager.addDynamicShortcuts(shortcuts);
        } catch (IllegalStateException | SecurityException | IllegalArgumentException ignored) {
            // The profile may still be locked or managed by a launcher that forbids shortcuts.
        }
    }
}
