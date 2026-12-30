package com.lingyuan.workbench;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.Locale;

/** A visible, local recording. Only an explicit tap in a focused window can start or resume it. */
public final class RecordingActivity extends AppCompatActivity implements RecordingSession.Observer {
    private RecordingSession session;
    private Button leave;
    private Button primary;
    private Button secondary;
    private TextView state;
    private TextView elapsed;
    private TextView remaining;
    private TextView notice;
    private TextView hint;
    private TextView advice;
    private RecordingLevel level;
    private ProgressBar progress;
    private AlertDialog confirm;
    private boolean handedOff;
    private boolean quiet;
    private int lastSecond = -1;
    private final Runnable tick = this::updateTime;

    private final ActivityResultLauncher<String> permission = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(), granted -> {
            if (isFinishing() || session == null) return;
            // A system permission dialog may have taken the user out of this activity.
            // Permission alone never starts a microphone.
            if (!granted && session.samples() == 0) {
                fail(session.dictation ? "未获得麦克风权限。请在系统设置中允许麦克风，或改用键盘输入。"
                    : "未获得麦克风权限。请在系统设置中允许麦克风，或导入本地录音。");
                return;
            }
            changed();
            if (!granted) hint.setText("未获得麦克风权限。可使用已录部分，或到系统设置中允许后再继续。");
        });

    @Override protected void onCreate(Bundle state) {
        String theme = getIntent().getStringExtra("theme");
        if ("dark".equals(theme)) getDelegate().setLocalNightMode(AppCompatDelegate.MODE_NIGHT_YES);
        else if ("light".equals(theme)) getDelegate().setLocalNightMode(AppCompatDelegate.MODE_NIGHT_NO);
        super.onCreate(state);
        session = RecordingPlugin.session(getIntent().getStringExtra("id"));
        if (session == null) {
            fail("录音会话已结束，请返回后重新录制。");
            return;
        }
        EdgeToEdge.enable(this);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
        var bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
        setContentView(R.layout.recording);
        layout();
        session.attach(this);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { askBeforeLeaving(); }
        });
        changed();
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private void layout() {
        View root = findViewById(R.id.recording_root);
        leave = findViewById(R.id.recording_leave);
        primary = findViewById(R.id.recording_primary);
        secondary = findViewById(R.id.recording_secondary);
        state = findViewById(R.id.recording_state);
        elapsed = findViewById(R.id.recording_elapsed);
        remaining = findViewById(R.id.recording_remaining);
        notice = findViewById(R.id.recording_notice);
        hint = findViewById(R.id.recording_hint);
        advice = findViewById(R.id.recording_advice);
        level = findViewById(R.id.recording_level);
        progress = findViewById(R.id.recording_progress);
        progress.setMax(session.sampleLimit);
        if (session.dictation) {
            setTitle(R.string.dictation_offline_title);
            TextView heading = findViewById(R.id.recording_heading);
            heading.setText(R.string.dictation_offline_title);
            advice.setText(R.string.dictation_offline_behavior);
            TextView format = findViewById(R.id.recording_format);
            format.setText(R.string.dictation_offline_format);
        }
        leave.setOnClickListener(v -> askBeforeLeaving());
        elapsed.setAutoSizeTextTypeUniformWithConfiguration(20, 54, 1, TypedValue.COMPLEX_UNIT_SP);
        var config = getResources().getConfiguration();
        boolean split = config.screenWidthDp >= 660 && config.screenHeightDp < 620;
        if (split) {
            LinearLayout body = findViewById(R.id.recording_body);
            body.setOrientation(LinearLayout.HORIZONTAL);
            for (int i = 0; i < body.getChildCount(); i++) {
                var params = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
                if (i > 0) params.setMarginStart(dp(20));
                body.getChildAt(i).setLayoutParams(params);
            }
        }
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            var bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int width = view.getWidth() > 0 ? view.getWidth() : dp(config.screenWidthDp);
            int side = Math.max(dp(18), (width - bars.left - bars.right - dp(split ? 1020 : 520)) / 2);
            view.setPadding(side + bars.left, bars.top + dp(4), side + bars.right, bars.bottom + dp(6));
            return insets;
        });
        root.addOnLayoutChangeListener((view, l, t, r, b, left, top, right, bottom) -> {
            if (r - l != right - left) ViewCompat.requestApplyInsets(view);
        });
    }

    private boolean granted() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private void start() {
        if (isFinishing() || !hasWindowFocus()) return;
        if (!granted()) {
            permission.launch(Manifest.permission.RECORD_AUDIO);
            return;
        }
        session.start();
    }

    private void action(Button button, String label, int background, int ink, Runnable click) {
        var shape = new GradientDrawable();
        shape.setCornerRadius(dp(15));
        shape.setColor(getColor(background));
        var ripple = ColorStateList.valueOf(0x24000000 | (getColor(ink) & 0x00ffffff));
        button.setBackground(new RippleDrawable(ripple, shape, null));
        button.setTextColor(getColor(ink));
        button.setText(label);
        button.setEnabled(click != null);
        button.setAlpha(click == null ? 0.6f : 1f);
        button.setOnClickListener(click == null ? null : view -> click.run());
        button.setVisibility(View.VISIBLE);
    }

    private void mainButton(String label, Runnable click) {
        action(primary, label, R.color.recording_brand, R.color.recording_on_action, click);
    }

    private void option(String label, Runnable click) {
        action(secondary, label, R.color.recording_accent, R.color.recording_brand, click);
    }

    @Override public void changed() {
        if (isFinishing() || isDestroyed()) return;
        var mode = session.state();
        boolean live = mode == RecordingSession.State.LIVE;
        if (live) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        elapsed.removeCallbacks(tick);
        secondary.setVisibility(View.GONE);
        boolean shortInput = session.dictation;
        boolean started = !shortInput && (session.samples() > 0 || session.active());
        leave.setEnabled(shortInput || mode != RecordingSession.State.SEALING);
        leave.setText(started ? "放弃" : "取消");
        leave.setTextColor(getColor(started ? R.color.recording_live : R.color.recording_muted));
        int tint = getColor(live ? R.color.recording_live : R.color.recording_brand);
        state.setTextColor(tint);
        progress.setProgressTintList(ColorStateList.valueOf(tint));
        level.tint(tint);
        notice.setTextColor(getColor(R.color.recording_ink));
        hint.setText(shortInput ? R.string.dictation_offline_privacy : R.string.recording_privacy);
        advice.setVisibility(View.VISIBLE);
        switch (mode) {
            case IDLE -> {
                state.setText("尚未开始");
                notice.setText(R.string.recording_consent);
                if (!session.message().isEmpty()) hint.setText(session.message());
                mainButton(granted() ? (shortInput ? "开始口述" : "开始录音") : "允许使用麦克风", this::start);
            }
            case STARTING, STOPPING, SEALING -> {
                String label = mode == RecordingSession.State.STARTING ? "正在准备"
                    : mode == RecordingSession.State.STOPPING ? "正在停止收音" : "正在整理录音";
                state.setText(label);
                notice.setText(session.message().isEmpty() ? label : session.message());
                mainButton(label, null);
            }
            case LIVE -> {
                state.setText(shortInput ? "正在口述" : "正在录音");
                quiet = false;
                notice.setText("正在使用麦克风");
                action(primary, shortInput ? "结束并转写" : "停止录音", R.color.recording_live, R.color.recording_on_action,
                    () -> session.pause(true, "麦克风已关闭。"));
                if (!shortInput) option("暂停录音", () -> session.pause(false, "暂停时间不计入录音。"));
            }
            case PAUSED, REVIEW -> {
                boolean paused = mode == RecordingSession.State.PAUSED;
                state.setText(paused ? "已暂停" : "录音已停止");
                notice.setText(session.message().isEmpty() ? "麦克风已关闭。" : session.message());
                if (shortInput) {
                    mainButton("转写已录部分", session::accept);
                    break;
                }
                hint.setText("使用录音后返回本机整理。放弃会清除这段录音。");
                advice.setVisibility(View.GONE);
                String resume = granted() ? "继续录音" : "允许麦克风后继续";
                if (paused && session.canContinue() && granted()) {
                    mainButton(resume, this::start);
                    option("使用已录部分", session::accept);
                } else {
                    mainButton("使用这段录音", session::accept);
                    if (session.canContinue()) option(resume, this::start);
                }
            }
            case READY -> {
                handedOff = true;
                setResult(Activity.RESULT_OK, new Intent().putExtra("id", session.id));
                finish();
                return;
            }
            case ERROR -> {
                fail(session.message());
                return;
            }
            case CLOSED -> {
                finish();
                return;
            }
        }
        updateTime();
    }

    private static String time(int seconds) {
        return String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60);
    }

    private void updateTime() {
        int samples = session.samples();
        int seconds = samples / RecordingWav.RATE;
        elapsed.setText(time(seconds) + "." + (samples / (RecordingWav.RATE / 10) % 10));
        if (seconds != lastSecond) {
            elapsed.setContentDescription("录音时长 " + seconds / 60 + " 分 " + seconds % 60 + " 秒");
            int limit = session.sampleLimit / RecordingWav.RATE;
            remaining.setText("剩余 " + time(limit - seconds) + " · 最长 " + limit / 60 + " 分钟");
            lastSecond = seconds;
        }
        progress.setProgress(samples);
        if (session.state() == RecordingSession.State.LIVE) {
            level.push(session.pollPeak());
            if (quiet != session.quiet()) {
                quiet = session.quiet();
                notice.setText(quiet ? "声音很轻，请检查麦克风或靠近声源。" : "正在使用麦克风");
            }
            elapsed.postDelayed(tick, 100);
        }
    }

    private void askBeforeLeaving() {
        if (session.dictation) {
            session.close();
            return;
        }
        if (session.state() == RecordingSession.State.SEALING) return;
        if (confirm != null && confirm.isShowing()) return;
        if (!session.active() && session.samples() == 0) {
            finish();
            return;
        }
        session.pause(false, "已暂停，点击继续可接着录制。");
        confirm = new AlertDialog.Builder(this)
            .setTitle(R.string.recording_discard)
            .setMessage(R.string.recording_discard_note)
            .setNegativeButton("保留录音", null)
            .setPositiveButton("放弃录音", (dialog, which) -> finish())
            .show();
    }

    private void fail(String message) {
        setResult(Activity.RESULT_CANCELED, new Intent().putExtra("problem", message));
        finish();
    }

    private void leaveForeground() {
        if (session == null || handedOff) return;
        // Permission dialogs occur only before capture. A live or sealing dictation must
        // never turn into a draft after its window has been covered or the phone locked.
        if (session.dictation && session.state() != RecordingSession.State.IDLE) {
            session.close();
            return;
        }
        session.pause(false, "离开录音页后已暂停，点击继续可接着录制。");
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) leaveForeground();
    }

    @Override protected void onPause() {
        leaveForeground();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (session != null && !isFinishing()) changed();
    }

    @Override protected void onDestroy() {
        if (elapsed != null) elapsed.removeCallbacks(tick);
        if (confirm != null) confirm.dismiss();
        if (session != null) {
            session.detach(this);
            if (!isChangingConfigurations() && !handedOff) session.close();
        }
        super.onDestroy();
    }
}
