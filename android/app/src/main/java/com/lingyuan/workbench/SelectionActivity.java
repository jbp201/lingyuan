package com.lingyuan.workbench;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** End the editor's activity-for-result contract here, outside the workbench task. */
public final class SelectionActivity extends Activity {
    static final String ACTION = "com.lingyuan.workbench.OPEN_SELECTION";
    private static final String ID = "selectionId";
    // Both activities dispatch on the main thread in this process. Task history may retain or
    // replay the launch intent, so it carries only an opaque, one-use reference to the selection.
    private static final Map<String, JSObject> pending = new HashMap<>();

    static JSObject take(Intent intent) {
        try {
            return pending.remove(intent.getStringExtra(ID));
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(RESULT_CANCELED);
        String id = UUID.randomUUID().toString();
        try {
            Intent source = getIntent();
            if (state != null || !Intent.ACTION_PROCESS_TEXT.equals(source.getAction())
                    || (source.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
            // Editors start PROCESS_TEXT for a result. Directly opening the workbench can put it
            // in the editor's task, creating another WebView and an independent share queue.
            pending.put(id, MobileFiles.selection(source));
            // Also release a handoff if the system blocks or abandons the launch.
            new Handler(Looper.getMainLooper()).postDelayed(() -> pending.remove(id), 120_000);
            Intent open = new Intent(this, MainActivity.class).setAction(ACTION)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(ID, id);
            startActivity(open);
        } catch (RuntimeException unavailable) {
            pending.remove(id);
            Toast.makeText(this, "无法打开选文，请缩短选区或改用系统分享。", Toast.LENGTH_LONG).show();
        } finally {
            finish();
        }
    }
}
