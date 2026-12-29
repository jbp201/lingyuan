package com.lingyuan.workbench;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;

/** Recent measured peaks only. No samples, names or transcription are kept by the view. */
public final class RecordingLevel extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float[] levels = new float[76];
    private int next;
    private int color;

    public RecordingLevel(Context context, AttributeSet attrs) {
        super(context, attrs);
        paint.setStrokeCap(Paint.Cap.ROUND);
        color = context.getColor(R.color.recording_brand);
    }

    void tint(int color) {
        this.color = color;
        invalidate();
    }

    void push(int peak) {
        float normalized = (float) (1 + 20 * Math.log10(Math.max(1, peak) / 32768.0) / 54);
        levels[next] = Math.max(0, Math.min(1, normalized));
        next = (next + 1) % levels.length;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        float gap = getWidth() / (float) levels.length;
        float center = getHeight() * 0.5f;
        paint.setColor(color);
        paint.setStrokeWidth(Math.max(1f, gap * 0.52f));
        for (int i = 0; i < levels.length; i++) {
            float amplitude = levels[(i + next) % levels.length];
            float x = gap * (i + 0.5f);
            float length = Math.max(0.5f, amplitude * center * 0.94f);
            paint.setAlpha(amplitude < 0.015f ? 88 : 130 + i * 125 / levels.length);
            canvas.drawLine(x, center - length, x, center + length, paint);
        }
    }
}
