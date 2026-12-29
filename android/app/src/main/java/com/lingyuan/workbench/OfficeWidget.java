package com.lingyuan.workbench;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.util.ArrayMap;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

/** A launcher for four local pages. The host never receives account details or user content. */
public final class OfficeWidget extends AppWidgetProvider {
    // The frame has 4 dp on each side. Reserve 48 dp per target and enough vertical
    // space for a 32 dp icon plus a Chinese label at 200% system font size.
    private static final int PAIR = 104, ROW = 200, ICON = 48, LABEL = 76;

    static boolean requestPin(Context context) {
        try {
            var host = context.getSystemService(AppWidgetManager.class);
            if (host == null || !host.isRequestPinAppWidgetSupported()) return false;
            Bundle extras = new Bundle();
            extras.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW,
                new RemoteViews(context.getPackageName(), R.layout.office_row));
            // The system owns the decision. A true return value only means the request was sent.
            return host.requestPinAppWidget(new ComponentName(context, OfficeWidget.class), extras, null);
        } catch (RuntimeException unavailable) {
            // A launcher or profile restriction can change between the check and the request.
            return false;
        }
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        if (Build.VERSION.SDK_INT >= 31) {
            // Let the host switch layouts immediately on resize, rotation and folding.
            var layouts = new ArrayMap<SizeF, RemoteViews>();
            size(layouts, context, PAIR, ICON);
            size(layouts, context, PAIR, LABEL);
            size(layouts, context, PAIR, ICON * 2);
            size(layouts, context, PAIR, LABEL * 2);
            size(layouts, context, ROW, ICON);
            size(layouts, context, ROW, LABEL);
            size(layouts, context, ROW, LABEL * 2);
            manager.updateAppWidget(ids, new RemoteViews(layouts));
        } else {
            for (int id : ids) updateLegacy(context, manager, id, manager.getAppWidgetOptions(id));
        }
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id,
                                                    Bundle options) {
        if (Build.VERSION.SDK_INT < 31) updateLegacy(context, manager, id, options);
    }

    private static void size(ArrayMap<SizeF, RemoteViews> layouts, Context context, int width, int height) {
        layouts.put(new SizeF(width, height), layout(context, width, height));
    }

    private static void updateLegacy(Context context, AppWidgetManager manager, int id, Bundle options) {
        RemoteViews portrait = layout(context, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, ROW),
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, LABEL));
        RemoteViews landscape = layout(context, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, ROW),
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, ICON));
        manager.updateAppWidget(id, new RemoteViews(landscape, portrait));
    }

    private static RemoteViews layout(Context context, int width, int height) {
        boolean narrow = width < ROW;
        boolean grid = height >= LABEL * 2 || (narrow && height >= ICON * 2);
        boolean all = !narrow || grid;
        boolean labels = height >= (grid ? LABEL * 2 : LABEL);
        var views = new RemoteViews(context.getPackageName(), grid ? R.layout.office_grid : R.layout.office_row);
        bind(context, views, R.id.widget_compose, R.id.widget_compose_label, "compose", true, labels);
        bind(context, views, R.id.widget_scan, R.id.widget_scan_label, "scan", all, labels);
        bind(context, views, R.id.widget_note, R.id.widget_note_label, HomeShortcuts.NOTE, true, labels);
        bind(context, views, R.id.widget_tasks, R.id.widget_tasks_label, "tasks", all, labels);
        return views;
    }

    private static void bind(Context context, RemoteViews views, int button, int label,
                             String page, boolean visible, boolean labels) {
        // The same layout may be reapplied at a different size. Reset every visibility explicitly.
        views.setViewVisibility(button, visible ? View.VISIBLE : View.GONE);
        views.setViewVisibility(label, labels ? View.VISIBLE : View.GONE);
        if (!visible) return;
        Intent open = HomeShortcuts.launch(context, page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        views.setOnClickPendingIntent(button,
            PendingIntent.getActivity(context, button, open, PendingIntent.FLAG_IMMUTABLE));
    }
}
