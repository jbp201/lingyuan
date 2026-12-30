package com.lingyuan.workbench;

import android.app.Activity;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** A process-local handle links the non-exported foreground activity to its initiating WebView. */
@CapacitorPlugin(name = "LingyuanRecorder")
public final class RecordingPlugin extends Plugin {
    private static RecordingSession active;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable expired = this::clear;
    private RecordingSession owner;
    private boolean waiting;
    private boolean reading;
    private boolean destroyed;
    private WebViewListener pageObserver;

    static RecordingSession session(String id) {
        return active != null && active.id.equals(id) ? active : null;
    }

    private void clear() {
        main.removeCallbacks(expired);
        var previous = owner;
        if (active == previous) active = null;
        owner = null;
        reading = false;
        if (previous != null) previous.close();
    }

    private void renew() {
        main.removeCallbacks(expired);
        main.postDelayed(expired, 120_000);
    }

    @PluginMethod public void beginRecording(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> {
            if (destroyed || getActivity() == null || !getActivity().hasWindowFocus()
                    || !getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                call.reject("请回到灵元前台后再开始录音。", "RECORDER");
                return;
            }
            if (id == null || !id.matches("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")) {
                call.reject("录音请求无效，请重新打开录音。", "RECORDER");
                return;
            }
            if (waiting || active != null) {
                call.reject("当前已有录音，请先完成或放弃。", "RECORDER");
                return;
            }
            try {
                owner = new RecordingSession(id, getContext().getCacheDir(), call.getBoolean("dictation", false));
                active = owner;
                waiting = true;
                var intent = new Intent(getContext(), RecordingActivity.class).putExtra("id", id);
                String theme = call.getString("theme", "");
                if ("dark".equals(theme) || "light".equals(theme)) intent.putExtra("theme", theme);
                startActivityForResult(call, intent, "recordingResult");
            } catch (RuntimeException error) {
                waiting = false;
                clear();
                call.reject("无法打开录音页，请回到前台重试。", "RECORDER");
            }
        });
    }

    @ActivityCallback private void recordingResult(PluginCall call, ActivityResult result) {
        waiting = false;
        var data = result.getData();
        if (call == null) {
            clear();
            return;
        }
        if (owner == null || !owner.id.equals(call.getString("id", ""))) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        if (result.getResultCode() == Activity.RESULT_OK && data != null
                && owner.id.equals(data.getStringExtra("id")) && owner.state() == RecordingSession.State.READY) {
            renew();
            call.resolve(new JSObject().put("size", owner.totalBytes()).put("dictation", owner.dictation));
            return;
        }
        String problem = data == null ? null : data.getStringExtra("problem");
        clear();
        if (problem == null) call.resolve(new JSObject().put("cancelled", true));
        else call.reject(problem, "RECORDER");
    }

    @PluginMethod public void readRecording(PluginCall call) {
        main.post(() -> {
            var item = owner;
            if (item == null || waiting || reading || item.state() != RecordingSession.State.READY
                    || !item.id.equals(call.getString("id", ""))) {
                call.reject("这段录音已关闭，请重新录制。", "RECORDER");
                return;
            }
            int offset = call.getInt("offset", -1);
            reading = true;
            renew();
            item.read(offset, (data, last) -> {
                if (owner != item) {
                    call.reject("录音已取消。", "CANCELLED");
                    return;
                }
                reading = false;
                if (last || data == null) clear();
                if (data == null) call.reject("本机录音读取失败，请重试。", "RECORDER");
                else call.resolve(new JSObject().put("base64", data));
            });
        });
    }

    @PluginMethod public void releaseRecording(PluginCall call) {
        main.post(() -> {
            if (owner != null && owner.id.equals(call.getString("id", ""))) clear();
            call.resolve();
        });
    }

    @Override protected void handleOnStart() {
        if (pageObserver != null) return;
        pageObserver = new WebViewListener() {
            @Override public void onPageStarted(WebView view) { clear(); }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                clear();
                return false;
            }
        };
        getBridge().addWebViewListener(pageObserver);
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        if (pageObserver != null) getBridge().removeWebViewListener(pageObserver);
        clear();
    }
}
