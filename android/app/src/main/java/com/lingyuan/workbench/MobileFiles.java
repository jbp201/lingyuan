package com.lingyuan.workbench;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Each share grants access to one temporary file. No broad external-storage permission. */
final class MobileFiles {
    private static final int CHUNK = 96 * 1024;
    private static final int INCOMING_LIMIT = 64 * 1024 * 1024;
    private static final int FILE_LIMIT = 48;
    private final Context context;
    private final File outgoing;
    private final File incoming;
    private final File captures;
    private volatile File currentPhoto;
    private Uri cameraGrant;
    private long nextCleanup;
    private final long openedAt = System.currentTimeMillis();
    private final Map<String, Transfer> writes = new ConcurrentHashMap<>();
    private final Map<String, File> reads = new ConcurrentHashMap<>();

    private static final class Transfer {
        final File file;
        final String mime;
        final int size;
        final String mode;

        Transfer(File file, String mime, int size, String mode) {
            this.file = file;
            this.mime = mime;
            this.size = size;
            this.mode = mode;
        }
    }

    MobileFiles(Context context) {
        this.context = context.getApplicationContext();
        outgoing = new File(context.getCacheDir(), "outgoing");
        incoming = new File(context.getCacheDir(), "incoming");
        captures = new File(context.getCacheDir(), "captures");
    }

    void cleanExpired() {
        long now = System.currentTimeMillis();
        long hour = 60L * 60 * 1000;
        if (now < nextCleanup) return;
        nextCleanup = now + hour;
        for (File root : new File[]{outgoing, incoming, captures}) {
            // Other apps may still read outgoing grants after we return to the foreground.
            long expired = root.equals(outgoing) ? Math.min(openedAt, now - 24 * hour) : now - hour;
            File[] directories = root.listFiles();
            if (directories == null) continue;
            for (File folder : directories) {
                if (folder.lastModified() >= expired) continue;
                File[] files = folder.listFiles();
                if (files != null) for (File file : files) {
                    if (file.equals(currentPhoto) || reads.containsValue(file) ||
                            writes.values().stream().anyMatch(item -> item.file.equals(file))) continue;
                    file.delete();
                }
                folder.delete();
            }
        }
    }

    private static File temporary(File root, String name) throws IOException {
        File folder = new File(root, UUID.randomUUID().toString());
        if (!folder.mkdirs()) throw new IOException("Temporary folder unavailable");
        File file = new File(folder, DocumentInfo.safeName(name));
        try {
            if (!file.createNewFile()) throw new IOException("Temporary file unavailable");
            return file;
        } catch (IOException | RuntimeException error) {
            folder.delete();
            throw error;
        }
    }

    private static void remove(File file) {
        if (file == null) return;
        file.delete();
        File dir = file.getParentFile();
        if (dir != null) dir.delete();
    }

    void begin(PluginCall call) throws IOException {
        String id = call.getString("id", "");
        int size = call.getInt("size", -1);
        if (id.isEmpty() || size < 0 || writes.containsKey(id)) throw new IOException("Invalid transfer");
        String mime = DocumentInfo.concreteType(call.getString("mime"));
        if (mime == null) mime = DocumentInfo.BINARY;
        String mode = call.getString("mode", "");
        if (!mode.matches("save|share|recognize")) throw new IOException("Unsupported transfer");
        File file = temporary("share".equals(mode) ? outgoing : incoming, call.getString("name", ""));
        writes.put(id, new Transfer(file, mime, size, mode));
    }

    void append(PluginCall call) throws IOException {
        Transfer item = writes.get(call.getString("id", ""));
        byte[] bytes = Base64.decode(call.getString("base64", ""), Base64.NO_WRAP);
        if (item == null || bytes.length > CHUNK || item.file.length() + bytes.length > item.size) {
            throw new IOException("Invalid transfer block");
        }
        try (FileOutputStream output = new FileOutputStream(item.file, true)) {
            output.write(bytes);
        }
    }

    private Transfer complete(String id) throws IOException {
        Transfer item = writes.get(id);
        if (item == null || item.file.length() != item.size) throw new IOException("Incomplete file");
        return item;
    }

    File recognitionInput(String id) throws IOException {
        Transfer item = complete(id);
        if (!"recognize".equals(item.mode)) throw new IOException("Invalid OCR input");
        return item.file;
    }

    Intent delivery(String id) throws IOException {
        Transfer item = complete(id);
        String name = item.file.getName();
        if ("save".equals(item.mode)) {
            return new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(item.mime).putExtra(Intent.EXTRA_TITLE, name);
        }
        if (!"share".equals(item.mode)) throw new IOException("Invalid share input");
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", item.file);
        Intent send = new Intent(Intent.ACTION_SEND).setType(item.mime)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, name)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(name, uri));
        return Intent.createChooser(send, context.getString(R.string.share_title));
    }

    void handedOff(String id) {
        // The selected recipient can still be reading. Age the cached copy out on later launches.
        writes.remove(id);
    }

    void discard(String id) {
        Transfer item = writes.remove(id);
        if (item != null) remove(item.file);
    }

    void save(String id, Uri destination) throws IOException {
        Transfer item = writes.remove(id);
        if (item == null) throw new IOException("Unknown transfer");
        try (InputStream input = new FileInputStream(item.file);
             OutputStream output = context.getContentResolver().openOutputStream(destination, "w")) {
            if (output == null) throw new IOException("Cannot write file");
            copy(input, output, item.size);
        } finally {
            remove(item.file);
        }
    }

    private static final class TooLarge extends IOException {
        final boolean started;
        boolean audio;
        TooLarge(boolean started) { this.started = started; }
    }

    private static void copy(InputStream source, OutputStream destination, int limit) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int count;
        // A pipe may not report its length. Read at most one byte beyond the remaining budget.
        while ((count = source.read(buffer, 0, limit >= buffer.length ? buffer.length : limit + 1)) != -1) {
            limit -= count;
            if (limit < 0) throw new TooLarge(true);
            destination.write(buffer, 0, count);
        }
    }

    private record Imported(File file, String mime) {}

    private static Iterable<?> values(Object extra) {
        if (extra instanceof List<?> list) return list;
        if (extra instanceof Object[] array) return Arrays.asList(array);
        return Collections.singletonList(extra);
    }

    private static String title(Intent intent) {
        try {
            CharSequence title = intent.getCharSequenceExtra(Intent.EXTRA_TITLE);
            return title == null ? "" : title.toString();
        } catch (RuntimeException invalid) {
            return "";
        }
    }

    @SuppressWarnings("deprecation")
    private static void collectShare(Intent intent, Set<Uri> sources, Set<String> lines) {
        var extras = intent.getExtras();
        if (extras != null) {
            for (Object value : values(extras.get(Intent.EXTRA_TEXT))) {
                if (value instanceof CharSequence item) lines.add(item.toString());
            }
            for (Object item : values(extras.get(Intent.EXTRA_STREAM))) {
                if (item instanceof Uri uri) sources.add(uri);
            }
        }
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                ClipData.Item item = clip.getItemAt(i);
                if (item.getUri() != null) sources.add(item.getUri());
                if (item.getText() != null) lines.add(item.getText().toString());
            }
        }
    }

    private static String declaredType(Intent intent, Set<Uri> sources) {
        String declared = intent.getType();
        // A recorder can share audio/* and put the exact type only on its single clip.
        if (sources.size() != 1 || Intent.ACTION_VIEW.equals(intent.getAction())
                || DocumentInfo.concreteType(declared) != null) return declared;
        ClipData clip = intent.getClipData();
        if (clip == null || clip.getItemCount() != 1 || !sources.contains(clip.getItemAt(0).getUri())
                || clip.getDescription() == null) return declared;
        String candidate = null;
        for (int i = 0; i < clip.getDescription().getMimeTypeCount(); i++) {
            String type = DocumentInfo.concreteType(clip.getDescription().getMimeType(i));
            if (!DocumentInfo.isAudioOrCaption(type)) continue;
            if (candidate != null && !candidate.equals(type)) return declared;
            candidate = type;
        }
        return candidate == null ? declared : candidate;
    }

    private static String selectionText(Intent intent) {
        try {
            // Android may provide styled text. Drop spans without resolving links, streams or
            // ClipData. Preserve indentation and line breaks for code, quotes and meeting notes.
            CharSequence source = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            return source == null ? null : source.toString();
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    static JSObject selection(Intent intent) {
        JSObject event = new JSObject().put("selection", true);
        String text = selectionText(intent);
        if (text == null) return event.put("issue", "原应用没有提供可读文字。也可以尝试用系统分享发送给灵元。");
        if (text.codePoints().allMatch(c -> Character.isWhitespace(c) || Character.isSpaceChar(c)
                || Character.isISOControl(c) || Character.getType(c) == Character.FORMAT)) {
            return event.put("issue", "选区里只有空白或不可见字符。");
        }
        return event.put("text", text);
    }

    JSObject receive(Intent intent) {
        Set<Uri> sources = new LinkedHashSet<>();
        Set<String> lines = new LinkedHashSet<>();
        // Opening one document never imports unrelated streams, text or ClipData from its sender.
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) collectShare(intent, sources, lines);
        if (sources.isEmpty() && intent.getData() != null &&
                "content".equals(intent.getData().getScheme())) sources.add(intent.getData());
        JSObject event = new JSObject();
        String text = String.join("\n", lines);
        if (!text.trim().isEmpty()) event.put("text", text);
        if (sources.isEmpty()) {
            if (event.length() == 0) event.put("issue", "没有收到可打开的文件或文字，请从原应用重新分享。");
            return event;
        }

        String title = sources.size() == 1 ? title(intent) : "";
        String declared = declaredType(intent, sources);
        List<Imported> imported = new ArrayList<>();
        int remaining = INCOMING_LIMIT, index = 0;
        boolean tooLarge = false, largeAudio = false, unreadable = false;
        for (Uri uri : sources) {
            if (index >= FILE_LIMIT) break;
            index++;
            try {
                Imported next = importFile(uri, title, declared, sources.size() == 1 ? 0 : index, remaining);
                imported.add(next);
                remaining -= (int) next.file().length();
            } catch (TooLarge e) {
                tooLarge = true;
                largeAudio |= e.audio;
                // A pipe without a declared length has already consumed our remaining read budget.
                if (e.started) break;
            } catch (IOException | RuntimeException problem) {
                unreadable = true;
            }
        }
        if (imported.size() != sources.size()) {
            String issue = "有 " + (sources.size() - imported.size()) + " 份文件未读入。";
            String limit = INCOMING_LIMIT / (1024 * 1024) + " MB";
            if (tooLarge && sources.size() == 1) {
                issue = "文件超过灵元单次接收上限（" + limit + "）。";
                if (!largeAudio) issue += "请缩小文件后重试。";
            } else if (tooLarge || sources.size() > FILE_LIMIT) {
                issue += "请分批分享，每批最多 " + FILE_LIMIT + " 份、共 " + limit + "。";
            }
            if (largeAudio) issue += "较大的音频请在「录音整理」中点「选择音频」，仍超限时请先分段。";
            if (unreadable) issue += "请确认文件可访问，或下载到本机后重试。";
            event.put("issue", issue);
        }
        JSArray items = new JSArray();
        for (Imported item : imported) {
            JSObject file = expose(item.file()).put("mime", item.mime());
            if (imported.size() == 1) event.put("file", file);
            else items.put(file);
        }
        if (items.length() > 0) event.put("files", items);
        return event;
    }

    private Imported importFile(Uri uri, String title, String declaredType, int sequence, int limit) throws IOException {
        if (!"content".equals(uri.getScheme()) || uri.getHost() == null ||
            (context.getPackageName() + ".fileprovider").equalsIgnoreCase(uri.getHost())) {
            throw new IOException("Invalid content provider");
        }
        var resolver = context.getContentResolver();
        DocumentInfo info = DocumentInfo.read(resolver, uri, title, declaredType, sequence);
        File file = null;
        try (AssetFileDescriptor descriptor = resolver.openAssetFileDescriptor(uri, "r")) {
            if (descriptor == null) throw new IOException("No document stream");
            long expected = descriptor.getLength();
            if (expected > limit) throw new TooLarge(false);
            file = temporary(incoming, info.name());
            try (InputStream input = descriptor.createInputStream(); OutputStream output = new FileOutputStream(file)) {
                copy(input, output, limit);
            }
            if (expected >= 0 && file.length() != expected) throw new IOException("Incomplete document");
        } catch (IOException | RuntimeException error) {
            remove(file);
            if (error instanceof TooLarge e) e.audio = info.isAudio();
            throw error;
        }
        return new Imported(file, info.mime());
    }

    private JSObject expose(File file) {
        String id = UUID.randomUUID().toString();
        reads.put(id, file);
        return new JSObject().put("id", id).put("name", file.getName()).put("size", file.length());
    }

    private Uri photoUri(File file) {
        return FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
    }

    Intent cameraIntent() throws IOException {
        currentPhoto = temporary(captures, "扫描页-" + System.currentTimeMillis() + ".jpg");
        Uri uri = photoUri(currentPhoto);
        cameraGrant = uri;
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("扫描页", uri));
        return intent;
    }

    JSObject completeCamera(boolean captured) {
        File photo = currentPhoto;
        currentPhoto = null;
        if (photo == null) return null;
        if (cameraGrant != null) {
            context.revokeUriPermission(cameraGrant,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            cameraGrant = null;
        }
        if (!captured || !photo.isFile() || photo.length() == 0 || photo.length() > 40 * 1024 * 1024) {
            remove(photo);
            return null;
        }
        // The same chunked path as incoming shares releases the temporary file after reading.
        return expose(photo);
    }

    JSObject read(String id, int offset) throws IOException {
        File file = reads.get(id);
        if (file == null || offset < 0 || offset >= file.length()) throw new IOException("Invalid offset");
        byte[] bytes = new byte[(int) Math.min(CHUNK, file.length() - offset)];
        try (RandomAccessFile reader = new RandomAccessFile(file, "r")) {
            reader.seek(offset);
            reader.readFully(bytes);
        }
        return new JSObject().put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
    }

    void release(String id) {
        remove(reads.remove(id));
    }

    void releaseIncoming() {
        for (String id : reads.keySet()) release(id);
    }
}
