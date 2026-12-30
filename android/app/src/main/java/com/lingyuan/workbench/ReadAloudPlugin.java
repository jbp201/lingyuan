package com.lingyuan.workbench;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.ViewTreeObserver;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.Set;

/** One explicitly selected, already-rendered phrase at a time. No files, service or audio capture. */
@CapacitorPlugin(name = "LingyuanReadAloud")
public final class ReadAloudPlugin extends Plugin {
    private static final String NO_VOICE = "未找到已安装的离线中文语音。请检查手机系统的文字转语音设置。";
    private static final String UNAVAILABLE = "本机语音引擎未能朗读，请检查系统的离线语音设置。";
    private final Handler main = new Handler(Looper.getMainLooper());
    private Playback current;
    private boolean destroyed;
    private boolean paused = true;
    private boolean observing;
    private final WebViewListener page = new WebViewListener() {
        @Override public void onPageStarted(WebView view) { end(); }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            end();
            return false;
        }
    };

    // The bridge builder replaces the initial WebView listener list after plugin load().
    @Override protected void handleOnStart() {
        if (!observing) {
            getBridge().addWebViewListener(page);
            observing = true;
        }
    }
    @Override protected void handleOnResume() { paused = false; }
    @Override protected void handleOnPause() { paused = true; end(); }
    @Override protected void handleOnStop() { end(); }
    @Override protected void handleOnDestroy() {
        destroyed = true;
        end();
        if (observing) getBridge().removeWebViewListener(page);
    }

    private void end() {
        if (current != null) current.finish(null);
    }

    private boolean foreground(Activity activity) {
        return !paused && !destroyed && !activity.isFinishing() && !activity.isDestroyed()
            && activity.hasWindowFocus();
    }

    @PluginMethod public void readPart(PluginCall call) {
        String id = call.getString("id", "");
        int index = call.getInt("index", -1);
        float speed = call.getFloat("speed", 1f);
        String text = call.getString("text", "");
        main.post(() -> {
            if (destroyed || !(getContext() instanceof Activity activity) || !foreground(activity)) {
                end();
                interrupted(call);
                return;
            }
            if (id == null || !id.matches("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}") || index < 0 || text == null
                || text.trim().isEmpty() || text.length() > Math.min(256, TextToSpeech.getMaxSpeechInputLength())
                || !(speed >= 0.75f && speed <= 1.5f)) {
                call.reject("未能读取这一段文字。", "READ_ALOUD");
                return;
            }
            if (index == 0) {
                end();
                current = new Playback(activity, id);
            }
            if (current == null || !current.id.equals(id) || current.next != index || current.pending != null) {
                interrupted(call);
                return;
            }
            current.submit(call, text, speed);
        });
    }

    @PluginMethod public void stopReading(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> {
            int offset = 0;
            boolean matched = current != null && current.id.equals(id);
            if (matched) {
                offset = current.offset;
                end();
            }
            call.resolve(new JSObject().put("offset", offset).put("matched", matched));
        });
    }

    private static void interrupted(PluginCall call) {
        call.resolve(new JSObject().put("interrupted", true));
    }

    // setVoice can start a download for voices marked notInstalled. Never select those,
    // never fall back to setLanguage, and recheck the engine's actual voice before each phrase.
    @SuppressWarnings("deprecation")
    static boolean localChinese(Voice voice) {
        if (voice == null || voice.getName() == null || voice.getName().isEmpty()
            || voice.isNetworkConnectionRequired() || voice.getLocale() == null) return false;
        String language = voice.getLocale().getLanguage();
        Set<String> flags = voice.getFeatures();
        return ("zh".equals(language) || "cmn".equals(language)) && flags != null
            && !flags.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
            && !flags.contains(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS);
    }

    private static Voice choose(Set<Voice> voices) {
        Voice best = null;
        int score = Integer.MIN_VALUE;
        if (voices != null) for (Voice voice : voices) {
            if (!localChinese(voice)) continue;
            Locale locale = voice.getLocale();
            int value = voice.getQuality() + ("CN".equals(locale.getCountry()) ? 800 : 0)
                + (locale.equals(Locale.getDefault()) ? 1200 : 0);
            if (best == null || value > score) {
                score = value;
                best = voice;
            }
        }
        return best;
    }

    private final class Playback extends UtteranceProgressListener {
        final Activity activity;
        final String id;
        int next;
        int offset;
        private PluginCall pending;
        private String text;
        private String spokenID;
        private String voiceName;
        private float speed;
        private TextToSpeech engine;
        private AudioManager audio;
        private AudioFocusRequest focus;
        private boolean listening;
        private ViewTreeObserver observer;
        private final Runnable expired = () -> finish(UNAVAILABLE);
        private final ViewTreeObserver.OnWindowFocusChangeListener window = focused -> {
            if (!focused) finish(null);
        };
        private final BroadcastReceiver unplug = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) finish(null);
            }
        };

        Playback(Activity activity, String id) {
            this.activity = activity;
            this.id = id;
        }

        void submit(PluginCall call, String phrase, float rate) {
            main.removeCallbacks(expired);
            pending = call;
            text = phrase;
            offset = 0;
            speed = rate;
            if (engine != null) {
                speak();
                return;
            }
            try {
                observer = activity.getWindow().getDecorView().getViewTreeObserver();
                observer.addOnWindowFocusChangeListener(window);
                main.postDelayed(expired, 12000);
                engine = new TextToSpeech(activity.getApplicationContext(),
                    status -> main.post(() -> ready(status)));
            } catch (RuntimeException e) {
                finish(UNAVAILABLE);
            }
        }

        private void ready(int status) {
            if (current != this) return;
            if (!foreground(activity)) { finish(null); return; }
            if (status != TextToSpeech.SUCCESS) { finish(NO_VOICE); return; }
            try {
                Voice voice = choose(engine.getVoices());
                if (voice == null || engine.setVoice(voice) != TextToSpeech.SUCCESS) {
                    finish(NO_VOICE);
                    return;
                }
                voiceName = voice.getName();
                AudioAttributes attributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
                if (engine.setAudioAttributes(attributes) != TextToSpeech.SUCCESS ||
                    engine.setOnUtteranceProgressListener(this) != TextToSpeech.SUCCESS) {
                    finish(UNAVAILABLE);
                    return;
                }
                audio = activity.getSystemService(AudioManager.class);
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attributes).setWillPauseWhenDucked(true)
                    .setOnAudioFocusChangeListener(change -> {
                        if (change < 0) finish(null);
                    }, main).build();
                if (audio == null || audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    finish("音频正被占用，请稍后再试。");
                    return;
                }
                IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
                if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(unplug, filter, Context.RECEIVER_NOT_EXPORTED);
                else activity.registerReceiver(unplug, filter);
                listening = true;
                speak();
            } catch (RuntimeException e) {
                finish(UNAVAILABLE);
            }
        }

        private void speak() {
            if (current != this) return;
            if (!foreground(activity)) { finish(null); return; }
            try {
                Voice active = engine.getVoice();
                if (!localChinese(active) || !voiceName.equals(active.getName())) {
                    finish(NO_VOICE);
                    return;
                }
                main.removeCallbacks(expired);
                main.postDelayed(expired, 120000);
                spokenID = id + "/" + next;
                if (engine.setSpeechRate(speed) != TextToSpeech.SUCCESS ||
                    engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, spokenID) != TextToSpeech.SUCCESS)
                    finish(UNAVAILABLE);
            } catch (RuntimeException e) {
                finish(UNAVAILABLE);
            }
        }

        private boolean isCurrent(String utterance) {
            return current == this && pending != null && spokenID != null && spokenID.equals(utterance);
        }

        @Override public void onStart(String utterance) {}

        @Override public void onRangeStart(String utterance, int start, int end, int frame) {
            main.post(() -> {
                if (isCurrent(utterance) && start >= 0 && start < text.length()
                    && !Character.isLowSurrogate(text.charAt(start))) offset = start;
            });
        }

        @Override public void onDone(String utterance) {
            main.post(() -> {
                if (!isCurrent(utterance)) return;
                main.removeCallbacks(expired);
                main.postDelayed(expired, 4000); // Bound an abandoned gap between two WebView calls.
                PluginCall call = pending;
                pending = null;
                text = null;
                offset = 0;
                next++;
                call.resolve(new JSObject().put("done", true));
            });
        }

        @Override public void onStop(String utterance, boolean ignored) {
            main.post(() -> { if (isCurrent(utterance)) finish(null); });
        }

        @SuppressWarnings("deprecation") // Abstract callback retained alongside the error-code overload.
        @Override public void onError(String utterance) { onError(utterance, TextToSpeech.ERROR); }

        @Override public void onError(String utterance, int code) {
            main.post(() -> {
                if (isCurrent(utterance)) finish(code == TextToSpeech.ERROR_NOT_INSTALLED_YET ? NO_VOICE : UNAVAILABLE);
            });
        }

        void finish(String reason) {
            if (current != this) return;
            current = null;
            main.removeCallbacks(expired);
            try {
                if (observer != null && observer.isAlive()) observer.removeOnWindowFocusChangeListener(window);
            } catch (RuntimeException ignored) { /* The window can already be torn down. */ }
            if (listening) try { activity.unregisterReceiver(unplug); } catch (RuntimeException ignored) {}
            if (engine != null) {
                try { engine.stop(); } catch (RuntimeException ignored) {}
                try { engine.shutdown(); } catch (RuntimeException ignored) {}
                engine = null;
            }
            if (audio != null && focus != null) {
                try { audio.abandonAudioFocusRequest(focus); } catch (RuntimeException ignored) {}
            }
            PluginCall call = pending;
            pending = null;
            text = null;
            if (call == null) return;
            if (reason != null) call.reject(reason, "READ_ALOUD");
            else interrupted(call);
        }
    }
}
