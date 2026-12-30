package com.lingyuan.workbench;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BiConsumer;

/** UI state lives on the main thread. One serial worker owns the WAV from first frame to last read. */
final class RecordingSession {
    enum State { IDLE, STARTING, LIVE, STOPPING, PAUSED, REVIEW, SEALING, READY, ERROR, CLOSED }
    interface Observer { void changed(); }

    final String id;
    final boolean dictation;
    final int sampleLimit;
    private final File cache;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Object gate = new Object();
    private final AtomicInteger peak = new AtomicInteger();
    private volatile boolean running;
    private volatile int samples;
    private volatile int quietSamples;
    private RecordingInput microphone;
    private RecordingWav wav;
    private Observer observer;
    private State state = State.IDLE;
    private boolean review;
    private boolean blocked;
    private String message = "";

    RecordingSession(String id, File cache, boolean dictation) {
        this.id = id;
        this.dictation = dictation;
        sampleLimit = dictation ? 120 * RecordingWav.RATE : RecordingWav.LIMIT;
        this.cache = cache;
    }

    State state() { return state; }
    String message() { return message; }
    int samples() { return samples; }
    int totalBytes() { return RecordingWav.HEADER + samples * 2; }
    int pollPeak() { return peak.getAndSet(0); }
    boolean quiet() { return quietSamples > 3 * RecordingWav.RATE; }
    boolean active() { return state == State.STARTING || state == State.LIVE; }
    boolean canContinue() { return !blocked && samples < sampleLimit; }
    void attach(Observer target) { observer = target; }
    void detach(Observer target) { if (observer == target) observer = null; }

    private void change(State next, String information) {
        state = next;
        message = information;
        if (observer != null) observer.changed();
    }

    void start() {
        if (!canContinue() || (state != State.IDLE && state != State.PAUSED && state != State.REVIEW)) return;
        running = true;
        review = false;
        quietSamples = 0;
        peak.set(0);
        change(State.STARTING, "正在准备麦克风");
        worker.execute(this::capture);
    }

    void pause(boolean finish, String reason) {
        if (!active()) return;
        review = finish;
        interrupt();
        change(State.STOPPING, reason);
    }

    // Serialise the start/stop boundary. In particular a late permission response or slow
    // device initialisation may not start a microphone after the window has lost focus.
    private void interrupt() {
        running = false;
        synchronized (gate) {
            if (microphone != null) {
                try { microphone.stop(); } catch (RuntimeException ignored) { /* released by worker */ }
            }
        }
    }

    private void capture() {
        String problem = null;
        boolean storage = false;
        try {
            if (!running) return;
            if (cache.getUsableSpace() < 2L * 1024 * 1024) throw new IOException();
            if (wav == null) wav = RecordingWav.open(cache);
            if (!running) return;
            try (var input = RecordingInput.open()) {
                try {
                    synchronized (gate) {
                        if (!running) return;
                        microphone = input;
                        input.start();
                    }
                    main.post(() -> {
                        if (state == State.STARTING && running) change(State.LIVE, "");
                    });
                    short[] block = new short[RecordingWav.BLOCK];
                    long lastData = SystemClock.elapsedRealtime();
                    long nextCheck = lastData + 350;
                    long nextSpace = lastData + 2_000;
                    while (running && samples < sampleLimit) {
                        long now = SystemClock.elapsedRealtime();
                        if (now >= nextCheck) {
                            if (input.silenced()) {
                                problem = "系统已将麦克风静音，请检查占用麦克风的应用和系统设置。";
                                break;
                            }
                            nextCheck = now + 350;
                        }
                        if (now >= nextSpace) {
                            if (cache.getUsableSpace() < 2L * 1024 * 1024) throw new IOException();
                            nextSpace = now + 2_000;
                        }
                        int n = input.read(block);
                        if (!running) break;
                        if (n < 0 || (n == 0 && now - lastData > 5_000)) throw new IllegalStateException();
                        if (n == 0) {
                            SystemClock.sleep(8);
                            continue;
                        }
                        lastData = now;
                        int high = wav.append(block, Math.min(n, sampleLimit - samples));
                        samples = wav.samples();
                        peak.accumulateAndGet(high, Math::max);
                        quietSamples = high < 64 ? quietSamples + n : 0;
                    }
                } finally {
                    synchronized (gate) {
                        microphone = null;
                        try { input.stop(); } catch (RuntimeException ignored) { /* close follows */ }
                    }
                }
            }
        } catch (IOException error) {
            storage = true;
            problem = "录音写入受阻，请检查本机可用空间。";
        } catch (SecurityException denied) {
            problem = "麦克风权限已关闭，请在系统设置中允许后重试。";
        } catch (RuntimeException error) {
            if (running) problem = "暂时无法使用麦克风，请结束其他录音或通话后重试。";
        } finally {
            running = false;
            String reason = problem;
            boolean noSpace = storage;
            main.post(() -> stopped(reason, noSpace));
        }
    }

    private void stopped(String problem, boolean noSpace) {
        if (state == State.CLOSED) return;
        if (samples == 0) {
            if (problem != null) change(State.ERROR, problem);
            else change(State.IDLE, "还没有录到声音，可以重新开始。");
            return;
        }
        blocked = noSpace || samples == sampleLimit;
        if (samples == sampleLimit) problem = dictation
            ? "已到 2 分钟上限，麦克风已关闭。" : "已到 45 分钟上限，录音已停止。";
        // Only an explicit “结束并转写” in a short session skips the recording review step.
        if (dictation && review && problem == null) {
            seal();
            return;
        }
        change(review || blocked ? State.REVIEW : State.PAUSED, problem == null ? message : problem);
    }

    void accept() {
        if ((state != State.PAUSED && state != State.REVIEW) || samples <= 0) return;
        seal();
    }

    private void seal() {
        change(State.SEALING, "正在整理本机录音");
        worker.execute(() -> {
            try {
                wav.seal();
                main.post(() -> {
                    if (state == State.SEALING) change(State.READY, "");
                });
            } catch (IOException | RuntimeException error) {
                main.post(() -> {
                    if (state == State.SEALING) change(State.ERROR, "录音文件未能完成，请检查本机存储空间。");
                });
            }
        });
    }

    void read(int offset, BiConsumer<String, Boolean> reply) {
        worker.execute(() -> {
            try {
                String data = Base64.encodeToString(wav.read(offset), Base64.NO_WRAP);
                boolean last = wav.complete();
                if (last) wav.close();
                main.post(() -> reply.accept(data, last));
            } catch (IOException | RuntimeException error) {
                main.post(() -> reply.accept(null, false));
            }
        });
    }

    void close() {
        if (state == State.CLOSED) return;
        interrupt();
        change(State.CLOSED, "");
        observer = null;
        worker.execute(() -> {
            if (wav != null) {
                try { wav.close(); } catch (IOException ignored) { /* anonymous temporary file */ }
                wav = null;
            }
        });
        worker.shutdown();
    }
}
