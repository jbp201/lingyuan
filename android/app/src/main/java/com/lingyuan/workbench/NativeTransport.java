package com.lingyuan.workbench;

import android.os.SystemClock;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.IOException;
import java.io.Reader;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BiConsumer;
import javax.net.ssl.SSLException;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** A request owns one cancellable call, one response, and at most one outstanding read. */
final class NativeTransport implements AutoCloseable {
    private static final long STALE_MS = 240_000;
    private static final int MAX_BODY = 48 * 1024 * 1024;
    private final Map<String, Exchange> active = new ConcurrentHashMap<>();
    private final Map<String, StringBuilder> staged = new ConcurrentHashMap<>();
    private final ScheduledExecutorService expiry = Executors.newSingleThreadScheduledExecutor();
    private final java.util.concurrent.ExecutorService reads = Executors.newCachedThreadPool();
    private final OkHttpClient base = new OkHttpClient.Builder()
        .dns(NetworkTarget::publicAddresses)
        // Keep rapid device updates on one connection, but retire idle sockets before a
        // short-lived HTTP/1.1 gateway closes them. In-flight streams are never idle.
        .connectionPool(new ConnectionPool(4, 3, TimeUnit.SECONDS))
        .proxy(Proxy.NO_PROXY)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(180, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .build();

    NativeTransport() {
        expiry.scheduleWithFixedDelay(() -> {
            long staleBefore = SystemClock.elapsedRealtime() - STALE_MS;
            for (Exchange exchange : active.values()) {
                if (exchange.touched < staleBefore) exchange.finish(true);
            }
        }, 60, 60, TimeUnit.SECONDS);
    }

    void stage(PluginCall call) {
        String id = call.getString("id", "");
        String text = call.getString("text", "");
        StringBuilder body = staged.computeIfAbsent(id, ignored -> new StringBuilder());
        if (body.length() + text.length() > MAX_BODY) {
            staged.remove(id);
            call.reject("请求内容过大，请拆分后再试。", "SIZE");
            return;
        }
        body.append(text);
        call.resolve();
    }

    boolean prepare(PluginCall call) throws Exception {
        String id = call.getString("id", "");
        StringBuilder body = staged.remove(id);
        NetworkTarget target = new NetworkTarget(call, body == null ? null : body.toString());
        Exchange exchange = new Exchange(id, target, call);
        if (id.isEmpty() || active.putIfAbsent(id, exchange) != null) {
            throw new IllegalArgumentException("Invalid request identifier");
        }
        return target.local;
    }

    void send(PluginCall call) {
        Exchange exchange = active.get(call.getString("id", ""));
        if (exchange == null) {
            call.reject("请求已取消。", "ABORTED");
            return;
        }
        reads.execute(exchange::open);
    }

    void read(PluginCall call) {
        Exchange exchange = active.get(call.getString("id", ""));
        if (exchange == null || exchange.reader == null) {
            call.reject("连接已关闭。", "CLOSED");
            return;
        }
        if (!exchange.reading.compareAndSet(false, true)) {
            call.reject("上一次读取尚未完成。", "BUSY");
            return;
        }
        reads.execute(() -> exchange.read(call));
    }

    void cancel(String id) {
        staged.remove(id);
        Exchange exchange = active.get(id);
        if (exchange != null) exchange.finish(true);
    }

    /** A bounded status lookup, separate from WebView streams. The caller owns cancellation. */
    Runnable checkRelay(NetworkTarget target, BiConsumer<Integer, String> result) {
        class Check implements Runnable {
            private volatile boolean stopped;
            private volatile Call request;

            void cancel() {
                stopped = true;
                Call call = request;
                if (call != null) call.cancel();
            }

            @Override public void run() {
                int code = 0;
                String data = null;
                try {
                    if (stopped) return;
                    Call call = target.open(base);
                    request = call;
                    call.timeout().timeout(8, TimeUnit.SECONDS);
                    if (stopped) {
                        call.cancel();
                        return;
                    }
                    try (Response response = call.execute()) {
                        code = response.code();
                        if (code == 200 && response.body() != null) {
                            try (ResponseBody sample = response.peekBody(2049)) {
                                if (sample.contentLength() <= 2048) data = sample.string();
                            }
                        }
                    }
                } catch (Exception offline) {
                    // A later tick can retry. Never log an authorization header or response body.
                } finally {
                    request = null;
                }
                if (!stopped) result.accept(code, data);
            }
        }
        Check check = new Check();
        reads.execute(check);
        return check::cancel;
    }

    private final class Exchange implements Callback {
        final String id;
        final NetworkTarget target;
        final PluginCall opening;
        final AtomicBoolean reading = new AtomicBoolean();
        volatile long touched = SystemClock.elapsedRealtime();
        volatile Call task;
        final AtomicReference<Response> response = new AtomicReference<>();
        volatile Reader reader;
        volatile boolean cancelled;

        Exchange(String id, NetworkTarget target, PluginCall opening) {
            this.id = id;
            this.target = target;
            this.opening = opening;
        }

        void open() {
            try {
                task = target.open(base);
                if (cancelled) {
                    task.cancel();
                    opening.reject("请求已取消。", "ABORTED");
                } else {
                    task.enqueue(this);
                }
            } catch (Exception error) {
                fail(opening, error);
            }
        }

        @Override public void onFailure(Call ignored, IOException error) {
            fail(opening, error);
        }

        @Override public void onResponse(Call ignored, Response value) {
            response.set(value);
            if (cancelled) {
                releaseBody();
                opening.reject("请求已取消。", "ABORTED");
                return;
            }
            ResponseBody body = value.body();
            if (body == null) {
                fail(opening, new IOException("Missing HTTP response"));
                return;
            }
            reader = body.charStream();
            touched = SystemClock.elapsedRealtime();
            JSObject headers = new JSObject();
            for (String key : value.headers().names()) {
                if (!key.equalsIgnoreCase("Set-Cookie")) {
                    headers.put(key.toLowerCase(Locale.ROOT), String.join(", ", value.headers(key)));
                }
            }
            if (target.retryAfter != null) headers.put("retry-after", target.retryAfter);
            JSObject result = new JSObject()
                .put("status", value.code())
                .put("headers", headers)
                .put("cookies", new JSArray(value.headers("Set-Cookie")));
            String pin = target.observedPin();
            if (pin != null) result.put("pin", pin);
            opening.resolve(result);
        }

        void read(PluginCall call) {
            touched = SystemClock.elapsedRealtime();
            JSObject result;
            try {
                if (cancelled) throw new IOException("Cancelled");
                char[] buffer = new char[32 * 1024 + 1];
                int n = reader.read(buffer, 0, buffer.length - 1);
                if (n > 0 && Character.isHighSurrogate(buffer[n - 1])) {
                    int tail = reader.read();
                    if (tail != -1) buffer[n++] = (char) tail;
                }
                result = new JSObject().put("done", n == -1);
                if (n > 0) result.put("text", new String(buffer, 0, n));
                if (n == -1) finish(false);
            } catch (Exception error) {
                fail(call, error);
                return;
            } finally {
                reading.set(false);
                if (cancelled) releaseBody();
            }
            touched = SystemClock.elapsedRealtime();
            call.resolve(result);
        }

        void fail(PluginCall call, Exception problem) {
            finish(false);
            if (cancelled) call.reject("请求已取消。", "ABORTED");
            else if (problem instanceof SSLException) {
                call.reject(target.local ? "电脑证书校验失败，请在电脑上核对指纹并重新配对。" :
                    "HTTPS 证书校验失败。", "TLS");
            } else if (problem instanceof SocketTimeoutException) {
                call.reject("连接超时，请检查网络。", "TIMEOUT");
            } else if (problem instanceof UnknownHostException) {
                call.reject("无法解析服务地址，请检查网络或地址设置。", "ADDRESS");
            } else {
                call.reject(target.local ? "无法连接电脑，请确认局域网权限与电脑服务状态。" :
                    "无法连接服务，请检查网络与服务地址。", "NETWORK");
            }
        }

        void finish(boolean cancel) {
            if (cancel) cancelled = true;
            active.remove(id, this);
            // Call.cancel() interrupts the socket. Response.close() may drain HTTP/1 chunks,
            // so only the reader can close the body while an SSE read is in progress.
            if (cancel && task != null) task.cancel();
            if (!cancel || !reading.get()) releaseBody();
        }

        private void releaseBody() {
            Response current = response.getAndSet(null);
            if (current != null) current.close();
        }
    }

    void releaseIdleConnections() {
        // OkHttp only evicts unused sockets. Calls, readers and waiting uploads remain owned by the UI.
        base.connectionPool().evictAll();
    }

    @Override public void close() {
        expiry.shutdownNow();
        for (Exchange exchange : active.values()) exchange.finish(true);
        staged.clear();
        reads.shutdownNow();
        releaseIdleConnections();
        base.dispatcher().executorService().shutdown();
    }
}
