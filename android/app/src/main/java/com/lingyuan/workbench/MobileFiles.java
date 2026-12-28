package com.lingyuan.workbench;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.MimeTypeMap;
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
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Each share grants access to one temporary file. No broad external-storage permission. */
final class MobileFiles {
    private static final int CHUNK = 96 * 1024;
    private static final int INCOMING_LIMIT = 64 * 1024 * 1024;
    private static final String DEFAULT_TYPE = "application/octet-stream";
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

    private static String safeName(String input) {
        String name = input.replaceAll("[\\p{Cc}\\p{Cf}<>:\"/\\\\|?*]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) return "灵元文件";
        if (name.codePointCount(0, name.length()) > 60) {
            int suffix = name.offsetByCodePoints(name.length(), -12);
            name = name.substring(0, name.offsetByCodePoints(0, 47)) + "…" + name.substring(suffix);
        }
        return name;
    }

    private static File temporary(File root, String name) throws IOException {
        File folder = new File(root, UUID.randomUUID().toString());
        if (!folder.mkdirs()) throw new IOException("Temporary folder unavailable");
        File file = new File(folder, safeName(name));
        if (!file.createNewFile()) throw new IOException("Temporary file unavailable");
        return file;
    }

    private static void remove(File file) {
        if (file == null) return;
        file.delete();
        File dir = file.getParentFile();
        if (dir != null) dir.delete();
    }

    private static String concreteType(String raw) {
        if (raw == null) return null;
        String value = raw.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        if ("image/jpg".equals(value)) return "image/jpeg";
        return value.matches("[a-z0-9.+-]+/[a-z0-9.+-]+") ? value : null;
    }

    void begin(PluginCall call) throws IOException {
        String id = call.getString("id", "");
        int size = call.getInt("size", -1);
        if (id.isEmpty() || size < 0 || writes.containsKey(id)) throw new IOException("Invalid transfer");
        String mime = concreteType(call.getString("mime", DEFAULT_TYPE));
        if (mime == null) mime = DEFAULT_TYPE;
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

    private static void copy(InputStream source, OutputStream destination, int limit) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int count;
        while ((count = source.read(buffer)) != -1) {
            limit -= count;
            if (limit < 0) throw new IOException("File too large");
            destination.write(buffer, 0, count);
        }
    }

    private record Imported(File file, String mime) {}

    @SuppressWarnings("deprecation")
    JSObject receive(Intent intent) throws IOException {
        Set<Uri> sources = new LinkedHashSet<>();
        Set<String> lines = new LinkedHashSet<>();
        var extras = intent.getExtras();
        if (extras != null) {
            Object text = extras.get(Intent.EXTRA_TEXT);
            if (text instanceof CharSequence value) lines.add(value.toString());
            if (text instanceof List<?> values) {
                for (Object value : values) if (value instanceof CharSequence item) lines.add(item.toString());
            }
            Object stream = extras.get(Intent.EXTRA_STREAM);
            if (stream instanceof Uri uri) sources.add(uri);
            if (stream instanceof List<?> streams) {
                for (Object item : streams) if (item instanceof Uri uri) sources.add(uri);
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
        if (sources.isEmpty() && intent.getData() != null &&
                "content".equals(intent.getData().getScheme())) sources.add(intent.getData());
        JSObject event = new JSObject();
        if (!lines.isEmpty()) event.put("text", String.join("\n", lines));
        if (sources.isEmpty()) return event;
        if (sources.size() > 48) throw new IOException("Too many files");
        List<Imported> imported = new ArrayList<>();
        int remaining = INCOMING_LIMIT;
        try {
            for (Uri uri : sources) {
                Imported next = importFile(uri, intent.getType(), remaining);
                imported.add(next);
                remaining -= (int) next.file().length();
            }
        } catch (IOException | RuntimeException failure) {
            for (Imported item : imported) remove(item.file());
            throw failure;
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

    private Imported importFile(Uri uri, String declaredType, int limit) throws IOException {
        if (!"content".equals(uri.getScheme()) ||
            (context.getPackageName() + ".fileprovider").equals(uri.getAuthority())) {
            throw new IOException("Invalid content provider");
        }
        ContentResolver resolver = context.getContentResolver();
        String name = "";
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) name = cursor.getString(0);
        }
        String mime = concreteType(resolver.getType(uri));
        MimeTypeMap types = MimeTypeMap.getSingleton();
        int dot = name.lastIndexOf('.');
        if ((mime == null || DEFAULT_TYPE.equals(mime)) && dot >= 0) {
            mime = types.getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
        }
        if (mime == null || DEFAULT_TYPE.equals(mime)) mime = concreteType(declaredType);
        if (mime == null) mime = DEFAULT_TYPE;
        if (name.isEmpty()) name = "灵元文件";
        String extension = types.getExtensionFromMimeType(mime);
        if (dot < 0 && extension != null) name += "." + extension;
        File file = temporary(incoming, name);
        try (InputStream input = resolver.openInputStream(uri); OutputStream output = new FileOutputStream(file)) {
            if (input == null) throw new IOException("No document stream");
            copy(input, output, limit);
        } catch (IOException | RuntimeException error) {
            remove(file);
            throw error;
        }
        return new Imported(file, mime);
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
}
