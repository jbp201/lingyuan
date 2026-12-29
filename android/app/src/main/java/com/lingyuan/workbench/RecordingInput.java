package com.lingyuan.workbench;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;

/** The only component that obtains microphone samples. It is created after a foreground tap. */
final class RecordingInput implements AutoCloseable {
    private final AudioRecord audio;
    private final VoiceRate conversion;

    private RecordingInput(AudioRecord audio) {
        this.audio = audio;
        int rate = audio.getSampleRate();
        conversion = rate == RecordingWav.RATE ? null : new VoiceRate(rate);
    }

    @SuppressLint("MissingPermission") // The activity checks RECORD_AUDIO again on every start and resume.
    static RecordingInput open() {
        int mono = AudioFormat.CHANNEL_IN_MONO;
        int bits = AudioFormat.ENCODING_PCM_16BIT;
        for (int rate : new int[] {RecordingWav.RATE, 48_000, 44_100}) {
            int min = AudioRecord.getMinBufferSize(rate, mono, bits);
            if (min <= 0) continue;
            AudioRecord device = null;
            try {
                AudioFormat format = new AudioFormat.Builder().setChannelMask(mono)
                    .setEncoding(bits).setSampleRate(rate).build();
                AudioRecord.Builder builder = new AudioRecord.Builder()
                    .setAudioSource(MediaRecorder.AudioSource.MIC).setAudioFormat(format)
                    .setBufferSizeInBytes(Math.max(min * 2, rate));
                if (Build.VERSION.SDK_INT >= 30) builder.setPrivacySensitive(true);
                device = builder.build();
                if (device.getState() != AudioRecord.STATE_INITIALIZED || device.getChannelCount() != 1
                        || device.getSampleRate() != rate || device.getAudioFormat() != bits) continue;
                RecordingInput input = new RecordingInput(device);
                device = null;
                return input;
            } catch (UnsupportedOperationException | IllegalArgumentException unsupported) {
                // Some devices accept only their native sample rate.
            } finally {
                if (device != null) device.release();
            }
        }
        throw new IllegalStateException("这台设备暂时无法打开麦克风。");
    }

    void start() {
        audio.startRecording();
        if (audio.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING)
            throw new IllegalStateException("麦克风未开始录音。");
    }

    int read(short[] samples) {
        int read = audio.read(samples, 0, samples.length, AudioRecord.READ_NON_BLOCKING);
        if (read <= 0 || conversion == null) return read;
        return conversion.convert(samples, read);
    }

    boolean silenced() {
        if (Build.VERSION.SDK_INT < 29) return false;
        var configuration = audio.getActiveRecordingConfiguration();
        return configuration != null && configuration.isClientSilenced();
    }

    void stop() {
        if (audio.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) audio.stop();
    }

    @Override public void close() {
        audio.release();
    }
}
