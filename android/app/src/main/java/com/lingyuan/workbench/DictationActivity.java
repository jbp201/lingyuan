package com.lingyuan.workbench;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.List;

/** A foreground, one-utterance session. Only explicitly accepted text reaches the composer. */
public final class DictationActivity extends AppCompatActivity {
    private static final int INK = Color.rgb(28, 31, 50);
    private static final int MUTED = Color.rgb(82, 86, 114);
    private static final int BRAND = Color.rgb(83, 73, 223);
    private SpeechRecognizer recognizer;
    private boolean local;
    private boolean system;
    private TextView description;
    private TextView transcript;
    private TextView status;
    private Button start;
    private Button accept;
    private Button fallback;
    private RadioButton chinese;
    private RadioButton english;
    private ProgressBar level;
    private final ActivityResultLauncher<String> microphone = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(), granted -> {
            if (isFinishing() || isDestroyed() || status == null) return;
            if (granted) status.setText("已允许使用麦克风，请点开始听写。");
            else status.setText("未授权麦克风。可在系统设置中开启，或返回使用键盘输入。");
        });

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        local = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this);
        system = SpeechRecognizer.isRecognitionAvailable(this);
        if (!local && !system) {
            setResult(Activity.RESULT_CANCELED, new Intent().putExtra("reason",
                "本机没有可用的系统语音识别服务。请改用离线口述或键盘输入。"));
            finish();
            return;
        }
        EdgeToEdge.enable(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        var bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);
        buildWindow();
        showMode();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView text(String label, int size, int color) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setLineSpacing(0, 1.22f);
        view.setPadding(0, dp(8), 0, dp(8));
        return view;
    }

    private Button button(String label) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextSize(16);
        button.setTextColor(BRAND);
        return button;
    }

    private RadioButton language(String label) {
        RadioButton choice = new RadioButton(this);
        choice.setId(View.generateViewId());
        choice.setText(label);
        choice.setTextColor(INK);
        choice.setButtonTintList(ColorStateList.valueOf(BRAND));
        return choice;
    }

    private void buildWindow() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(248, 249, 254));
        int margin = dp(20);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            var pad = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(margin + pad.left, pad.top + dp(8), margin + pad.right, pad.bottom + dp(18));
            return WindowInsetsCompat.CONSUMED;
        });
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        Button cancel = button("取消");
        cancel.setOnClickListener(v -> finish());
        toolbar.addView(cancel);
        TextView title = text(getString(R.string.dictation_title), 18, INK);
        title.setGravity(Gravity.CENTER);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        accept = button("插入文字");
        accept.setEnabled(false);
        accept.setAlpha(0.45f);
        accept.setOnClickListener(v -> {
            String value = transcript.getText().toString().trim();
            if (!value.isEmpty()) {
                setResult(Activity.RESULT_OK, new Intent().putExtra("value", value));
                finish();
            }
        });
        toolbar.addView(accept);
        root.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));

        description = text("", 14, MUTED);
        root.addView(description);
        RadioGroup languages = new RadioGroup(this);
        languages.setOrientation(LinearLayout.HORIZONTAL);
        chinese = language("普通话");
        english = language("English");
        languages.addView(chinese, new RadioGroup.LayoutParams(0, -2, 1));
        languages.addView(english, new RadioGroup.LayoutParams(0, -2, 1));
        languages.check(chinese.getId());
        root.addView(languages);
        ScrollView content = new ScrollView(this);
        transcript = text("", 22, INK);
        transcript.setTextIsSelectable(true);
        transcript.setHintTextColor(MUTED);
        transcript.setHint("听写结果会显示在这里，确认后再插入。");
        content.addView(transcript);
        root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        status = text("选择语言，然后开始听写。", 14, MUTED);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);
        level = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        level.setProgressTintList(ColorStateList.valueOf(BRAND));
        root.addView(level, new LinearLayout.LayoutParams(-1, dp(6)));
        fallback = button("改用系统语音服务");
        fallback.setVisibility(View.GONE);
        fallback.setOnClickListener(v -> {
            local = false;
            showMode();
            status.setText("请先确认系统语音服务的数据处理方式。");
        });
        root.addView(fallback);
        start = new Button(this);
        start.setBackgroundTintList(ColorStateList.valueOf(BRAND));
        start.setTextColor(Color.WHITE);
        start.setTextSize(17);
        start.setOnClickListener(v -> beginOrStop());
        root.addView(start, new LinearLayout.LayoutParams(-1, dp(60)));
        setContentView(root);
    }

    private void showMode() {
        description.setText(local
            ? "本机识别 · 使用设备已有的离线语音模型，灵元不保存录音。"
            : "将使用系统语音服务并优先请求离线识别。该服务可能联网处理音频，灵元仅接收文字。");
        start.setText(local ? "开始本机听写" : "开始系统听写");
        fallback.setVisibility(View.GONE);
    }

    private void beginOrStop() {
        if (recognizer != null) {
            status.setText("正在整理听写结果…");
            start.setEnabled(false);
            recognizer.stopListening();
        } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            microphone.launch(Manifest.permission.RECORD_AUDIO);
        } else {
            listen();
        }
    }

    private void listen() {
        if (isFinishing() || isDestroyed() || !hasWindowFocus() || recognizer != null) return;
        try {
            recognizer = local && Build.VERSION.SDK_INT >= 31
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this)
                : SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new Listener(recognizer));
            Intent request = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, chinese.isChecked() ? "zh-CN" : "en-US")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            transcript.setText("");
            accept.setEnabled(false);
            accept.setAlpha(0.45f);
            chinese.setEnabled(false);
            english.setEnabled(false);
            fallback.setVisibility(View.GONE);
            start.setText("结束听写");
            status.setText("正在启动麦克风…");
            recognizer.startListening(request);
        } catch (RuntimeException problem) {
            end("语音服务无法启动，请检查麦克风和系统语音设置。", true);
        }
    }

    private void end(String message, boolean failed) {
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current != null) current.destroy();
        level.setProgress(0);
        chinese.setEnabled(true);
        english.setEnabled(true);
        status.setText(message);
        start.setEnabled(true);
        start.setText("重新听写");
        boolean hasText = transcript.length() > 0;
        accept.setEnabled(hasText);
        accept.setAlpha(hasText ? 1 : 0.45f);
        fallback.setVisibility(failed && local && system ? View.VISIBLE : View.GONE);
    }

    private final class Listener implements RecognitionListener {
        private final SpeechRecognizer source;

        Listener(SpeechRecognizer source) { this.source = source; }

        @Override public void onReadyForSpeech(Bundle params) {
            if (source == recognizer) status.setText("请说话…");
        }

        @Override public void onBeginningOfSpeech() {
            if (source == recognizer) status.setText("正在听写…");
        }

        @Override public void onRmsChanged(float rms) {
            if (source == recognizer) level.setProgress(Math.max(0, Math.min(100, Math.round((rms + 2) * 8))));
        }

        @Override public void onBufferReceived(byte[] data) {}
        @Override public void onEvent(int type, Bundle params) {}

        @Override public void onEndOfSpeech() {
            if (source != recognizer) return;
            status.setText("正在整理听写结果…");
            start.setEnabled(false);
        }

        @Override public void onError(int code) {
            if (source != recognizer) return;
            String message = switch (code) {
                case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                    "没有听清，请靠近麦克风再试。";
                case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
                    "未找到该语言的识别模型，请更换语言或在系统中下载语言包。";
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "麦克风权限不可用。";
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "语音服务正忙，请稍后重试。";
                default -> "语音服务暂时不可用，可检查网络或系统语音设置。";
            };
            end(message, true);
        }

        private void present(Bundle result) {
            List<String> choices = result.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (choices != null && !choices.isEmpty() && choices.get(0) != null) {
                transcript.setText(choices.get(0).trim());
            }
        }

        @Override public void onResults(Bundle results) {
            if (source != recognizer) return;
            present(results);
            end(transcript.length() == 0 ? "未识别出文字，请重试。" : "请核对文字，确认后插入。", false);
        }

        @Override public void onPartialResults(Bundle results) {
            if (source == recognizer) present(results);
        }
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused && recognizer != null) end("已停止听写。", false);
    }

    @Override protected void onPause() {
        if (recognizer != null) end("已停止听写。", false);
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (recognizer != null) recognizer.destroy();
        super.onDestroy();
    }
}
