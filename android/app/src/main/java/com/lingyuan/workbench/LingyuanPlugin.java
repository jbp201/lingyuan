package com.lingyuan.workbench;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "Lingyuan", permissions = {
    @Permission(alias = "lan", strings = {"android.permission.ACCESS_LOCAL_NETWORK"}),
    @Permission(alias = "documentCamera", strings = {Manifest.permission.CAMERA}),
    @Permission(alias = "notices", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public final class LingyuanPlugin extends Plugin {
    private static final String LAN = "android.permission.ACCESS_LOCAL_NETWORK";
    private NoticeCenter noticeCenter;
    private final List<PluginCall> noticeRequests = new ArrayList<>();
    private boolean paused;
    private volatile boolean closed;
    private RelayService.Session relay;
    private volatile long relayUntil;
    private WebViewListener relayLifecycle;
    private Boolean keyboardVisible;
    private boolean splitWindow;
    // Save a rotated account token without waiting for a large document provider to finish.
    private final ExecutorService credentials = Executors.newSingleThreadExecutor();
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final ExecutorService recognition = Executors.newSingleThreadExecutor();
    private final List<PendingLan> waiting = new ArrayList<>();
    private DeviceVault vault;
    private MobileFiles files;
    private NativeTransport network;
    private DesktopDiscovery discovery;
    private boolean activityOpen;
    private Integer surfaceColor;
    private Intent emptyLaunchShare;

    @Override public void load() {
        vault = new DeviceVault(getContext());
        noticeCenter = new NoticeCenter(getContext());
        files = new MobileFiles(getContext());
        network = new NativeTransport();
        relay = new RelayService.Session(getContext(), network, noticeCenter, this::relayChanged);
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (hasListeners("back")) notifyListeners("back", new JSObject());
                else getActivity().moveTaskToBack(true);
            }
        });
    }

    @Override public Boolean shouldOverrideLoad(Uri url) {
        // The sign-in site and external links are never loaded into this privileged WebView.
        return !"https".equals(url.getScheme()) || !"localhost".equals(url.getHost())
            || (url.getPort() != -1 && url.getPort() != 443);
    }

    @PluginMethod public void readSecret(PluginCall call) {
        credentials.execute(() -> {
            try {
                String value = vault.read(call.getString("key", ""));
                JSObject result = new JSObject();
                if (value != null) result.put("value", value);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("无法解密本机记录，请重新登录或解锁设备。", "STORAGE");
            }
        });
    }

    @PluginMethod public void writeSecret(PluginCall call) {
        credentials.execute(() -> {
            try {
                vault.write(call.getString("key", ""), call.getString("value"));
                call.resolve();
            } catch (Exception error) {
                call.reject("未能安全保存本机记录，请检查设备存储空间。", "STORAGE");
            }
        });
    }

    @PluginMethod public void stageBody(PluginCall call) { network.stage(call); }
    @PluginMethod public void nextChunk(PluginCall call) { network.read(call); }

    @PluginMethod public void abort(PluginCall call) {
        network.cancel(call.getString("id", ""));
        call.resolve();
    }

    @PluginMethod public void openRequest(PluginCall call) {
        try {
            if (network.prepare(call)) requireLan(call, () -> network.send(call));
            else network.send(call);
        } catch (Exception problem) {
            call.reject("请使用有效的 HTTPS 地址。连接电脑时请核对配对信息。", "INVALID_REQUEST");
        }
    }

    @PluginMethod public void findHosts(PluginCall call) {
        requireLan(call, () -> {
            if (discovery != null) {
                call.reject("正在查找附近的电脑。", "BUSY");
                return;
            }
            discovery = new DesktopDiscovery(getContext(), call, () -> discovery = null);
            discovery.start();
        });
    }

    private record PendingLan(PluginCall call, Runnable operation) {}

    private void requireLan(PluginCall call, Runnable operation) {
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < 37 || getContext().checkSelfPermission(LAN) == PackageManager.PERMISSION_GRANTED) {
                operation.run();
                return;
            }
            waiting.add(new PendingLan(call, operation));
            if (waiting.size() == 1) requestPermissionForAlias("lan", call, "lanPermission");
        });
    }

    @PermissionCallback private void lanPermission(PluginCall ignored) {
        boolean granted = getContext().checkSelfPermission(LAN) == PackageManager.PERMISSION_GRANTED;
        List<PendingLan> pending = new ArrayList<>(waiting);
        waiting.clear();
        for (PendingLan item : pending) {
            if (granted) {
                item.operation().run();
            } else {
                network.cancel(item.call().getString("id", ""));
                item.call().reject("连接电脑需要局域网权限。请在系统设置中允许灵元访问附近设备。", "LAN_DENIED");
            }
        }
    }

    @PluginMethod public void installedBuild(PluginCall call) {
        JSObject info = new JSObject();
        info.put("version", BuildConfig.VERSION_NAME);
        info.put("code", BuildConfig.VERSION_CODE);
        call.resolve(info);
    }

    @PluginMethod public void deviceName(PluginCall call) {
        String model = Build.MODEL;
        if (!model.toLowerCase(java.util.Locale.ROOT).startsWith(Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT))) {
            model = Build.MANUFACTURER + " " + model;
        }
        call.resolve(new JSObject().put("value", model.trim()));
    }

    @PluginMethod public void login(PluginCall call) {
        launch(call, new Intent(getContext(), LoginActivity.class), "loginResult");
    }

    @PluginMethod public void scanPairing(PluginCall call) {
        launch(call, new Intent(getContext(), PairScannerActivity.class), "scanResult");
    }

    @PluginMethod public void capturePage(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
                call.reject("设备未提供相机，请从相册选取图片。", "NO_CAMERA");
            } else if (getContext().checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("documentCamera", call, "documentCameraPermission");
            } else {
                documentCameraPermission(call);
            }
        });
    }

    @PermissionCallback private void documentCameraPermission(PluginCall call) {
        if (call == null) return;
        if (getContext().checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            call.reject("未授权相机，仍可从相册选取图片。", "CAMERA_DENIED");
            return;
        }
        if (activityOpen) {
            call.reject("请先完成正在进行的操作。", "BUSY");
            return;
        }
        try {
            activityOpen = true;
            startActivityForResult(call, files.cameraIntent(), "documentPhoto");
        } catch (Exception problem) {
            activityOpen = false;
            files.completeCamera(false);
            call.reject("无法启动系统相机，请从相册选取图片。", "CAMERA_UNAVAILABLE");
        }
    }

    @ActivityCallback private void documentPhoto(PluginCall call, ActivityResult result) {
        activityOpen = false;
        boolean captured = result.getResultCode() == Activity.RESULT_OK;
        JSObject file = files.completeCamera(call != null && captured);
        if (call == null) return;
        if (!captured) call.reject("已取消拍照。", "CANCELLED");
        else if (file == null) call.reject("未读取到完整照片，请从相册选择 40 MB 以内的图片。", "CAMERA_FILE");
        else call.resolve(file);
    }

    @PluginMethod public void dictate(PluginCall call) {
        launch(call, new Intent(getContext(), DictationActivity.class), "dictationResult");
    }

    @ActivityCallback private void dictationResult(PluginCall call, ActivityResult result) {
        activityOpen = false;
        if (call == null) return;
        Intent data = result.getData();
        String value = data == null ? null : data.getStringExtra("value");
        if (result.getResultCode() == Activity.RESULT_OK && value != null) {
            call.resolve(new JSObject().put("value", value));
        } else if (data != null && data.hasExtra("reason")) {
            call.reject(data.getStringExtra("reason"), "VOICE_UNAVAILABLE");
        } else {
            call.reject("已取消语音输入。", "CANCELLED");
        }
    }

    @PluginMethod public void recognizeText(PluginCall call) {
        recognize(call, false);
    }

    @PluginMethod public void recognizeLayout(PluginCall call) {
        recognize(call, true);
    }

    private void recognize(PluginCall call, boolean layout) {
        String id = call.getString("id", "");
        recognition.execute(() -> {
            try {
                var image = files.recognitionInput(id);
                if (layout) {
                    call.resolve(ImageText.layout(image));
                    return;
                }
                String text = ImageText.read(image);
                if (text.isEmpty()) call.reject("未发现清晰文字，请换用正向、清晰的图片。", "NO_TEXT");
                else call.resolve(new JSObject().put("text", text));
            } catch (ImageText.TooDense tooDense) {
                call.reject("本页文字过密，请裁切到表格区域再识别。", "OCR_DENSE");
            } catch (Exception problem) {
                call.reject("图片识别失败，请尝试 JPG 或 PNG 格式的清晰图片。", "OCR");
            } finally {
                files.discard(id);
            }
        });
    }

    private void launch(PluginCall call, Intent intent, String callback) {
        getActivity().runOnUiThread(() -> {
            if (activityOpen) {
                call.reject("请先完成正在进行的操作。", "BUSY");
                return;
            }
            activityOpen = true;
            try {
                startActivityForResult(call, intent, callback);
            } catch (RuntimeException error) {
                activityOpen = false;
                call.reject("无法打开所需的系统窗口。", "ACTIVITY");
            }
        });
    }

    @ActivityCallback private void loginResult(PluginCall call, ActivityResult result) {
        activityOpen = false;
        if (call == null) return;
        Intent data = result.getData();
        String value = data == null ? null : data.getStringExtra("refresh");
        if (result.getResultCode() == Activity.RESULT_OK && value != null && !value.isEmpty()) {
            call.resolve(new JSObject().put("refresh", value));
        } else if (data != null && data.hasExtra("reason")) {
            call.reject(data.getStringExtra("reason"), "LOGIN");
        } else {
            call.reject("已取消登录。", "CANCELLED");
        }
    }

    @ActivityCallback private void scanResult(PluginCall call, ActivityResult result) {
        activityOpen = false;
        if (call == null) return;
        Intent data = result.getData();
        String value = data == null ? null : data.getStringExtra("value");
        if (result.getResultCode() == Activity.RESULT_OK && value != null) {
            call.resolve(new JSObject().put("value", value));
        } else {
            call.reject("已取消扫码。", "CANCELLED");
        }
    }

    @PluginMethod public void openUrl(PluginCall call) {
        Uri uri = Uri.parse(call.getString("url", ""));
        if (!("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
            || uri.getHost() == null || uri.getUserInfo() != null) {
            call.reject("不支持该链接。", "ADDRESS");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("无法打开外部浏览器。", "BROWSER");
            }
        });
    }

    @PluginMethod public void background(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().moveTaskToBack(true);
            call.resolve();
        });
    }

    @PluginMethod public void surface(PluginCall call) {
        boolean dark = call.getBoolean("dark", false);
        getActivity().runOnUiThread(() -> {
            surfaceColor = dark ? Color.rgb(23, 25, 31) : Color.WHITE;
            getActivity().getWindow().getDecorView().setBackgroundColor(surfaceColor);
            call.resolve();
        });
    }

    @Override protected void handleOnConfigurationChanged(Configuration config) {
        super.handleOnConfigurationChanged(config);
        if (surfaceColor != null) {
            var decor = getActivity().getWindow().getDecorView();
            decor.post(() -> decor.setBackgroundColor(surfaceColor));
        }
    }

    @PluginMethod public void beginFile(PluginCall call) {
        disk.execute(() -> {
            try {
                files.begin(call);
                call.resolve();
            } catch (Exception error) {
                call.reject("无法准备导出文件。", "FILE");
            }
        });
    }

    @PluginMethod public void appendFile(PluginCall call) {
        disk.execute(() -> {
            try {
                files.append(call);
                call.resolve();
            } catch (Exception error) {
                call.reject("文件写入失败，请检查可用空间。", "FILE");
            }
        });
    }

    @PluginMethod public void finishFile(PluginCall call) {
        String id = call.getString("id", "");
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = files.delivery(id);
                if (Intent.ACTION_CREATE_DOCUMENT.equals(intent.getAction())) {
                    launch(call, intent, "saveResult");
                } else {
                    getActivity().startActivity(intent);
                    files.handedOff(id);
                    call.resolve();
                }
            } catch (Exception error) {
                files.discard(id);
                call.reject("无法导出或分享文件。", "FILE");
            }
        });
    }

    @ActivityCallback private void saveResult(PluginCall call, ActivityResult result) {
        activityOpen = false;
        if (call == null) return;
        String id = call.getString("id", "");
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            files.discard(id);
            call.reject("已取消保存。", "CANCELLED");
            return;
        }
        disk.execute(() -> {
            try {
                files.save(id, uri);
                call.resolve();
            } catch (Exception error) {
                call.reject("文件未能保存到所选位置。", "FILE");
            }
        });
    }

    @PluginMethod public void discardFile(PluginCall call) {
        files.discard(call.getString("id", ""));
        call.resolve();
    }

    private void deliver(String event, JSObject payload) {
        // Capacitor registers listeners on its plugin thread. Queue cold-start events on that same
        // thread so they cannot race the transition from retained events to live listeners.
        if (closed) return;
        getBridge().execute(() -> {
            if (!closed) notifyListeners(event, payload, true);
        });
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        // On package replacement Android may recreate the task from a stripped SEND and
        // immediately deliver the user's real action before resume. Only that empty launch
        // placeholder can be superseded. Real shares always enter the FIFO, including repeats.
        emptyLaunchShare = null;
        if (SelectionActivity.ACTION.equals(intent.getAction())) {
            JSObject selection = SelectionActivity.take(intent);
            if (selection != null) disk.execute(() -> deliver("shared", selection));
            return;
        }
        String ticket = noticeCenter.ticket(intent);
        if (ticket != null) {
            followNotification(ticket);
            return;
        }
        String shortcut = HomeShortcuts.destination(getContext(), intent);
        if (shortcut != null) {
            deliver("shortcut", new JSObject().put("action", shortcut));
            return;
        }
        boolean viewing = Intent.ACTION_VIEW.equals(intent.getAction()) &&
                intent.getData() != null && "content".equals(intent.getData().getScheme());
        if (!viewing && !Intent.ACTION_SEND.equals(intent.getAction()) &&
            !Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) return;
        if (!viewing && intent == getActivity().getIntent()
                && !getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)
                && emptySend(intent)) {
            emptyLaunchShare = intent;
            return;
        }
        enqueueShare(intent);
    }

    private static boolean emptySend(Intent intent) {
        try {
            return intent.getData() == null && intent.getClipData() == null
                && !intent.hasExtra(Intent.EXTRA_STREAM) && !intent.hasExtra(Intent.EXTRA_TEXT);
        } catch (RuntimeException malformed) {
            return false;
        }
    }

    private void enqueueShare(Intent intent) {
        // A single FIFO handles both file batches and plain text, even when the next share arrives
        // before the current provider has finished. Never replace an earlier intent with the latest.
        disk.execute(() -> {
            if (closed) return;
            try {
                JSObject payload = files.receive(intent);
                String target = HomeShortcuts.recipient(intent);
                if (target != null) payload.put("target", target);
                deliver("shared", payload);
            } catch (RuntimeException malformed) {
                deliver("shared", new JSObject().put("issue", "无法读取分享内容，请从原应用重新分享。"));
            }
        });
    }

    @PluginMethod public void readShare(PluginCall call) {
        disk.execute(() -> {
            try {
                call.resolve(files.read(call.getString("id", ""), call.getInt("offset", 0)));
            } catch (Exception error) {
                call.reject("无法读取分享文件。", "FILE");
            }
        });
    }

    @PluginMethod public void releaseShare(PluginCall call) {
        files.release(call.getString("id", ""));
        call.resolve();
    }

    @PluginMethod public void relaySession(PluginCall call) {
        Object value = call.getData().opt("minutes");
        int minutes = value instanceof Number n && n.doubleValue() == n.intValue() ? n.intValue() : -1;
        if (minutes != 0 && minutes != 15 && minutes != 30 && minutes != 60 && minutes != 120) {
            call.reject("请选择 15、30、60 或 120 分钟。", "RELAY_DURATION");
            return;
        }
        if (minutes != 0 && !hasListeners("relayTick")) {
            call.reject("接力通道尚未就绪，请稍后重试。", "RELAY_UNAVAILABLE");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (minutes == 0) {
                relay.stop();
                call.resolve(new JSObject().put("until", 0));
            } else if (closed || paused || getActivity().isFinishing() ||
                    !getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                call.reject("请在灵元打开时手动开启后台接力。", "RELAY_FOREGROUND");
            } else if (!noticeCenter.enabled()) {
                call.reject("请先允许灵元通知，再开启后台接力。", "NOTICE_PERMISSION");
            } else {
                relay.start(call, minutes);
            }
        });
    }

    @PluginMethod public void relayStatus(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(new JSObject().put("until", relay.status())));
    }

    @PluginMethod public void relayAck(PluginCall call) {
        Object value = call.getData().opt("until");
        long until = value instanceof Number n && n.doubleValue() == n.longValue() ? n.longValue() : 0;
        String channel = call.getString("channel", "");
        String cursor = call.getString("cursor", "");
        getActivity().runOnUiThread(() -> {
            if (!closed) relay.acknowledge(until, channel, cursor);
            call.resolve();
        });
    }

    private void relayChanged(long until) {
        relayUntil = until;
        if (closed) return;
        // Never retain timer events. A delayed WebView must not replay an expired session.
        getBridge().execute(() -> {
            if (closed || until != relayUntil) return;
            if (hasListeners("relayTick")) {
                notifyListeners("relayTick", new JSObject().put("until", until));
            } else if (until > 0) {
                getActivity().runOnUiThread(() -> {
                    if (relayUntil == until) relay.stop();
                });
            }
        });
    }

    private String noticePermissionState() {
        if (noticeCenter.enabled()) return "granted";
        if (!noticeCenter.runtimeGranted() && getPermissionState("notices") != PermissionState.DENIED) {
            return "prompt";
        }
        return "denied";
    }

    @PluginMethod public void quickTarget(PluginCall call) {
        disk.execute(() -> {
            String status = HomeShortcuts.quickTarget(getContext(), call.getString("id"));
            if (!closed) call.resolve(new JSObject().put("status", status));
        });
    }

    @PluginMethod public void requestWidgetPin(PluginCall call) {
        var activity = getActivity();
        activity.runOnUiThread(() -> {
            boolean requested = !closed && activity.hasWindowFocus()
                && activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)
                && OfficeWidget.requestPin(activity);
            call.resolve(new JSObject().put("status", requested ? "requested" : "unsupported"));
        });
    }

    @PluginMethod public void notificationPermission(PluginCall call) {
        call.resolve(new JSObject().put("state", noticePermissionState()));
    }

    @PluginMethod public void requestNotificationPermission(PluginCall call) {
        // Only an explicit press in settings reaches the system's permission dialog.
        getActivity().runOnUiThread(() -> {
            String state = noticePermissionState();
            if (!"prompt".equals(state)) {
                call.resolve(new JSObject().put("granted", "granted".equals(state)));
                return;
            }
            noticeRequests.add(call);
            if (noticeRequests.size() == 1) {
                requestPermissionForAlias("notices", call, "permissionResult");
            }
        });
    }

    @PermissionCallback private void permissionResult(PluginCall ignored) {
        boolean granted = noticeCenter.enabled();
        for (PluginCall pending : noticeRequests) {
            pending.resolve(new JSObject().put("granted", granted));
        }
        noticeRequests.clear();
    }

    @PluginMethod public void openNotificationSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(noticeCenter.settings());
                call.resolve();
            } catch (RuntimeException unavailable) {
                try {
                    getActivity().startActivity(noticeCenter.appSettings());
                    call.resolve();
                } catch (RuntimeException blocked) {
                    call.reject("请前往系统设置，在灵元应用信息中打开通知。", "SETTINGS");
                }
            }
        });
    }

    @PluginMethod public void notify(PluginCall call) {
        credentials.execute(() -> {
            try {
                noticeCenter.post(call.getString("kind", "update"), call.getObject("target"));
                call.resolve();
            } catch (SecurityException denied) {
                // A runtime grant can be revoked between checking and posting.
                call.reject("通知权限已关闭。", "NOTICE_PERMISSION");
            } catch (Exception error) {
                call.reject("无法显示本机提醒，可在任务中心查看。", "NOTICE");
            }
        });
    }

    private void followNotification(String ticket) {
        credentials.execute(() -> {
            try {
                JSObject target = noticeCenter.consume(ticket);
                if (target != null) deliver("notice", target);
            } catch (Exception expired) {
                // A key invalidated by an OS reset cannot authorize navigation.
            }
        });
    }

    @Override protected void handleOnPause() {
        paused = true;
    }

    void windowChanged(boolean keyboard, boolean split) {
        if (keyboardVisible != null && keyboardVisible == keyboard && splitWindow == split) return;
        keyboardVisible = keyboard;
        splitWindow = split;
        deliver("windowState", new JSObject().put("keyboard", keyboard).put("split", split));
    }

    @Override protected void handleOnResume() {
        if (emptyLaunchShare != null) {
            enqueueShare(emptyLaunchShare);
            emptyLaunchShare = null;
        }
        if (!paused) return; // Initial application loading is handled by the shared startup path.
        paused = false;
        notifyListeners("resume", new JSObject());
    }

    @Override protected void handleOnStart() {
        if (relayLifecycle == null) {
            relayLifecycle = new WebViewListener() {
                @Override public void onPageStarted(WebView view) { relay.stop(); }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    relay.stop();
                    return false;
                }
            };
            getBridge().addWebViewListener(relayLifecycle);
        }
        relay.background(false);
        if (!disk.isShutdown()) disk.execute(files::cleanExpired);
    }

    @Override protected void handleOnStop() {
        relay.background(true);
    }

    void trimIdle() {
        if (disk.isShutdown()) return;
        disk.execute(() -> {
            network.releaseIdleConnections();
            files.cleanExpired();
        });
    }

    @Override protected void handleOnDestroy() {
        closed = true;
        relay.stop();
        if (relayLifecycle != null) getBridge().removeWebViewListener(relayLifecycle);
        if (discovery != null) discovery.finish(true);
        waiting.clear();
        noticeRequests.clear();
        network.close();
        credentials.shutdown();
        recognition.shutdown();
        disk.execute(files::releaseIncoming);
        disk.shutdown();
    }
}
