package com.lingyuan.workbench;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import java.util.ArrayList;
import java.util.List;

/** These shortcuts navigate only. Neither capture nor an outbound message starts on launch. */
final class HomeShortcuts {
    static final String NOTE = "note";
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

    static void install(Context context) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        if (manager == null) return;
        try {
            int count = Math.min(ACTIONS.length, manager.getMaxShortcutCountPerActivity());
            if (count == 0 || manager.isRateLimitingActive()) return;
            List<ShortcutInfo> existing = manager.getDynamicShortcuts();
            boolean changed = existing.size() != count;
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
            if (changed) manager.setDynamicShortcuts(shortcuts);
        } catch (IllegalStateException | SecurityException ignored) {
            // The profile may still be locked or managed by a launcher that forbids shortcuts.
        }
    }
}
