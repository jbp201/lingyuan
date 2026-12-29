package com.lingyuan.workbench;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/** Navigation and one explicit camera request. Shortcuts never submit a message. */
final class HomeShortcuts {
    static final String NOTE = "note";
    private static final String PHOTO = "photo";
    private static final String ENTRY = "camera-entry";
    private static final String STYLE = "ink-icons-v1";
    private static final String PREFIX = "delivery.";
    private static final String CATEGORY = "com.lingyuan.workbench.category.PAIRED_DEVICE";
    private record Action(String key, int title, int icon) {}
    private static final Action[] ACTIONS = {
        new Action("compose", R.string.shortcut_compose, R.drawable.ly_compose),
        new Action(PHOTO, R.string.shortcut_photo, R.drawable.ly_photo),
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

    private static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("lingyuan-shortcuts", Context.MODE_PRIVATE);
    }

    static String destination(Context context, Intent intent) {
        if (actionName(context, PHOTO).equals(intent.getAction())) {
            // MainActivity is exported. A bare third-party Intent must not launch the camera.
            try {
                String proof = settings(context).getString(ENTRY, null);
                if (proof == null || !proof.equals(intent.getStringExtra(ENTRY)) ||
                        intent.getData() != null || intent.getClipData() != null) return null;
                intent.removeExtra(ENTRY);
                intent.setAction(Intent.ACTION_MAIN);
                return PHOTO;
            } catch (RuntimeException unavailable) {
                return null;
            }
        }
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
            int limit = capacity(manager);
            List<ShortcutInfo> current = manager.getDynamicShortcuts();
            boolean room = limit >= ACTIONS.length;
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
                if (old.startsWith(PREFIX) && !old.equals(id) && !retired.contains(old)) retired.add(old);
            }
            if (!retired.isEmpty()) {
                manager.disableShortcuts(retired, context.getString(R.string.shortcut_retired));
                if (Build.VERSION.SDK_INT >= 30) manager.removeLongLivedShortcuts(retired);
            }
            if (id == null) {
                if (!retired.isEmpty()) install(context);
                return room ? "off" : "unsupported";
            }
            if (current.stream().anyMatch(s -> s.getId().equals(id) && s.isEnabled())) return "enabled";
            if (!room) return "unsupported";
            if (manager.isRateLimitingActive()) return "limited";
            List<ShortcutInfo> active = manager.getDynamicShortcuts();
            if (active.size() >= limit) {
                // Only the optional menu entry may yield a slot. Its pinned copies remain usable.
                if (active.stream().noneMatch(s -> "link".equals(s.getId()))) return "limited";
                manager.removeDynamicShortcuts(Collections.singletonList("link"));
            }
            var target = recipientInfo(context, id, Math.min(limit - 1, ACTIONS.length));
            if (!manager.addDynamicShortcuts(Collections.singletonList(target))) return "limited";
            return manager.getDynamicShortcuts().stream().anyMatch(s -> s.getId().equals(id) && s.isEnabled())
                ? "enabled" : "unsupported";
        } catch (RuntimeException unavailable) {
            return "unsupported";
        }
    }

    private static int capacity(ShortcutManager manager) {
        return Math.max(0, manager.getMaxShortcutCountPerActivity() - manager.getManifestShortcuts().size());
    }

    private static ShortcutInfo recipientInfo(Context context, String id, int rank) {
        var builder = new ShortcutInfo.Builder(context, id)
            .setShortLabel(context.getString(R.string.shortcut_recipient))
            .setIcon(Icon.createWithResource(context, R.drawable.ly_link))
            .setIntent(launch(context, "link"))
            .setCategories(Collections.singleton(CATEGORY))
            .setRank(rank);
        if (Build.VERSION.SDK_INT >= 30) builder.setLongLived(true);
        return builder.build();
    }

    private static int position(String id) {
        for (int i = 0; i < ACTIONS.length; i++) if (ACTIONS[i].key().equals(id)) return i;
        return -1;
    }

    private static ShortcutInfo entry(Context context, int rank, String proof) {
        Action action = ACTIONS[rank];
        Intent intent = launch(context, action.key());
        if (PHOTO.equals(action.key())) intent.putExtra(ENTRY, proof);
        return new ShortcutInfo.Builder(context, action.key())
            .setShortLabel(context.getString(action.title()))
            .setIcon(Icon.createWithResource(context, action.icon()))
            .setIntent(intent)
            .setRank(rank)
            .build();
    }

    static void install(Context context) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        if (manager == null) return;
        try {
            if (manager.isRateLimitingActive()) return;
            List<ShortcutInfo> existing = manager.getDynamicShortcuts();
            int slots = capacity(manager);
            for (ShortcutInfo item : existing) if (position(item.getId()) < 0) slots--;
            int count = Math.min(ACTIONS.length, Math.max(0, slots));
            if (count == 0) return;
            SharedPreferences prefs = settings(context);
            String proof = prefs.getString(ENTRY, null);
            boolean migrate = proof == null || !prefs.getBoolean(STYLE, false);
            if (proof == null) {
                proof = UUID.randomUUID().toString();
                prefs.edit().putString(ENTRY, proof).apply();
            }
            // Keep existing Direct Share targets, even when the launcher offers fewer slots.
            List<String> hidden = new ArrayList<>();
            for (ShortcutInfo item : existing) if (position(item.getId()) >= count) hidden.add(item.getId());
            if (!hidden.isEmpty()) manager.removeDynamicShortcuts(hidden);
            boolean changed = migrate || !hidden.isEmpty();
            List<ShortcutInfo> shortcuts = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                Action action = ACTIONS[i];
                String label = context.getString(action.title());
                int rank = i;
                changed |= existing.stream().noneMatch(item -> item.getId().equals(action.key())
                    && label.contentEquals(item.getShortLabel()) && item.getRank() == rank);
                shortcuts.add(entry(context, i, proof));
            }
            if (!changed || !manager.addDynamicShortcuts(shortcuts)) return;
            if (migrate) {
                List<ShortcutInfo> updates = new ArrayList<>();
                for (ShortcutInfo item : manager.getPinnedShortcuts()) {
                    int rank = position(item.getId());
                    if (rank >= count && item.isEnabled()) updates.add(entry(context, rank, proof));
                }
                for (ShortcutInfo item : existing) {
                    if (item.getId().startsWith(PREFIX) && item.isEnabled())
                        updates.add(recipientInfo(context, item.getId(), count));
                }
                if (!updates.isEmpty() && !manager.updateShortcuts(updates)) return;
                prefs.edit().putBoolean(STYLE, true).apply();
            }
        } catch (IllegalStateException | SecurityException | IllegalArgumentException ignored) {
            // The profile may still be locked or managed by a launcher that forbids shortcuts.
        }
    }
}
