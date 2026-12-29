package com.lingyuan.workbench;

import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** One PCM stream per explicit recording. It is never exposed via a file provider. */
final class RecordingWav implements Closeable {
    static final int RATE = 16_000;
    static final int LIMIT = 45 * 60 * RATE;
    static final int HEADER = 44;
    static final int BLOCK = 2_048;
    static final int TRANSFER = 192 * 1024;

    private final RandomAccessFile stream;
    private final byte[] data = new byte[2 * BLOCK];
    private int samples;
    private int sent;
    private boolean sealed;

    static RecordingWav open(File cache) throws IOException {
        File temp = File.createTempFile("ly-voice-", ".tmp", cache);
        RandomAccessFile stream = null;
        try {
            stream = new RandomAccessFile(temp, "rw");
            // On Android the open descriptor remains usable after unlink. No recorded data
            // has a directory entry, even if the process is killed without a lifecycle callback.
            if (!temp.delete()) throw new IOException("无法准备私有录音空间。");
            RecordingWav wav = new RecordingWav(stream);
            stream = null;
            return wav;
        } finally {
            if (stream != null) stream.close();
            if (temp.exists()) temp.delete();
        }
    }

    RecordingWav(RandomAccessFile stream) throws IOException {
        this.stream = stream;
        stream.setLength(0);
        stream.write(new byte[HEADER]);
    }

    int samples() { return samples; }
    int size() { return HEADER + samples * 2; }
    boolean full() { return samples == LIMIT; }
    boolean complete() { return sealed && sent == size(); }

    int append(short[] pcm, int count) throws IOException {
        if (sealed || count < 0 || count > Math.min(pcm.length, BLOCK)) throw new IOException("录音数据异常。");
        count = Math.min(count, LIMIT - samples);
        int peak = 0;
        for (int i = 0; i < count; i++) {
            int value = pcm[i];
            data[i * 2] = (byte) value;
            data[i * 2 + 1] = (byte) (value >> 8);
            peak = Math.max(peak, Math.abs(value));
        }
        stream.write(data, 0, count * 2);
        samples += count;
        return peak;
    }

    void seal() throws IOException {
        if (samples <= 0 || sealed) throw new IOException("没有可用的录音。");
        int bytes = samples * 2;
        byte[] header = ByteBuffer.allocate(HEADER).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(0x46464952).putInt(bytes + 36).putInt(0x45564157) // RIFF ... WAVE
            .putInt(0x20746d66).putInt(16).putShort((short) 1).putShort((short) 1) // fmt, PCM, mono
            .putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16)
            .putInt(0x61746164).putInt(bytes).array(); // data
        if (stream.length() < size()) throw new IOException("录音文件不完整。");
        stream.setLength(size());
        stream.seek(0);
        stream.write(header);
        stream.seek(0);
        sealed = true;
    }

    byte[] read(int offset) throws IOException {
        if (!sealed || offset != sent || sent >= size()) throw new IOException("录音读取位置无效。");
        byte[] block = new byte[Math.min(TRANSFER, size() - sent)];
        stream.readFully(block);
        sent += block.length;
        return block;
    }

    @Override public void close() throws IOException {
        stream.close();
    }
}
