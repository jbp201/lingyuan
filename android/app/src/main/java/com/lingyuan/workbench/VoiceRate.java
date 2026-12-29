package com.lingyuan.workbench;

/** Downsample only when a device cannot open the requested 16 kHz microphone. */
final class VoiceRate {
    private static final int TAPS = 95;
    private final int rate;
    private final int step;
    private final float[][] filters;
    private final short[] ring = new short[TAPS];
    private int next;
    private int phase;

    VoiceRate(int input) {
        if (input != 48_000 && input != 44_100) throw new IllegalArgumentException("输入采样率不支持。");
        rate = input;
        step = input == 48_000 ? RecordingWav.RATE : 100;
        filters = new float[RecordingWav.RATE / step][TAPS];
        // Normalized low-pass sinc kernels with a Blackman window. For 44.1 kHz the
        // fractional position repeats after 160 outputs. State spans consecutive reads.
        double cutoff = 2 * 6_800.0 / rate;
        for (int p = 0; p < filters.length; p++) {
            float[] taps = filters[p];
            double total = 0;
            for (int j = 0; j < TAPS; j++) {
                double angle = Math.PI * 2 * j / (TAPS - 1);
                double window = 0.42 - 0.5 * Math.cos(angle) + 0.08 * Math.cos(2 * angle);
                double x = Math.PI * cutoff * (j - (TAPS - 1) / 2 - (double) p / filters.length);
                double value = window * (x == 0 ? 1 : Math.sin(x) / x);
                taps[j] = (float) value;
                total += value;
            }
            for (int j = 0; j < TAPS; j++) taps[j] /= (float) total;
        }
    }

    int convert(short[] input, int count) {
        int written = 0;
        for (int i = 0; i < count; i++) {
            ring[next] = input[i];
            if (++next == TAPS) next = 0;
            phase += RecordingWav.RATE;
            if (phase < rate) continue;
            phase -= rate;
            float[] taps = filters[phase / step];
            float value = 0;
            int k = next;
            for (int j = 0; j < TAPS; j++) {
                if (--k < 0) k = TAPS - 1;
                value += taps[j] * ring[k];
            }
            input[written++] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(value)));
        }
        return written;
    }
}
