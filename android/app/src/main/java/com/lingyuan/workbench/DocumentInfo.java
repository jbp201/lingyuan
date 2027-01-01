package com.lingyuan.workbench;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.text.BreakIterator;
import java.util.Locale;
import java.util.regex.Pattern;

/** Display metadata is optional. Some cloud providers only implement opening a stream. */
record DocumentInfo(String name, String mime) {
    static final String BINARY = "application/octet-stream";

    // Keep the extensions used by the import screen stable across Android MIME databases.
    private record Format(String extension, String mime, String... aliases) {}
    private static final Format[] FORMATS = {
        new Format("lywork", "application/vnd.lingyuan.work"),
        new Format("lyboard", "application/vnd.lingyuan.board"),
        new Format("lyvault", "application/vnd.lingyuan.vault"),
        new Format("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        new Format("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        new Format("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
        new Format("json", "application/json", "text/json"),
        new Format("wav", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"),
        new Format("mp3", "audio/mpeg",
            "audio/mp3", "audio/mpeg3", "audio/x-mp3", "audio/x-mpeg", "audio/x-mpeg-3"),
        new Format("m4a", "audio/mp4", "audio/m4a", "audio/x-m4a"),
        new Format("aac", "audio/aac", "audio/x-aac", "audio/mp4a-latm", "audio/aacp"),
        new Format("ogg", "audio/ogg", "audio/x-ogg", "audio/vorbis", "application/ogg"),
        new Format("opus", "audio/opus", "audio/x-opus"),
        new Format("flac", "audio/flac", "audio/x-flac"),
        new Format("webm", "audio/webm", "audio/weba", "audio/x-webm"),
        new Format("srt", "application/x-subrip",
            "application/srt", "application/x-srt", "text/srt", "text/x-srt", "text/x-subrip"),
        new Format("vtt", "text/vtt",
            "text/webvtt", "text/x-webvtt", "application/vtt", "application/webvtt", "application/x-webvtt"),
        new Format("weba", "audio/webm"),
        new Format("txt", "text/plain"),
        new Format("svg", "image/svg+xml"),
        new Format("html", "text/html"),
        new Format("htm", "text/html"),
        new Format("md", "text/markdown"),
        new Format("markdown", "text/markdown"),
        new Format("csv", "text/csv"),
        new Format("tsv", "text/tab-separated-values"),
        new Format("ics", "text/calendar"),
        new Format("py", "text/x-python"),
        new Format("ipynb", "application/x-ipynb+json"),
        new Format("bib", "application/x-bibtex"),
        new Format("ris", "application/x-research-info-systems"),
        new Format("glb", "model/gltf-binary"),
        new Format("obj", "model/obj"),
        new Format("mtl", "model/mtl"),
        new Format("jpg", "image/jpeg")
    };

    static String concreteType(String raw) {
        if (raw == null) return null;
        String value = raw.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        for (Format format : FORMATS) {
            for (String alias : format.aliases) if (alias.equals(value)) return format.mime;
        }
        return switch (value) {
            case "image/jpg" -> "image/jpeg";
            case "application/csv" -> "text/csv";
            case "application/x-zip-compressed" -> "application/zip";
            case "text/x-markdown" -> "text/markdown";
            case BINARY, "binary/octet-stream", "application/unknown" -> null;
            default -> value.matches("[a-z0-9.+-]+/[a-z0-9.+-]+") ? value : null;
        };
    }

    private static String fromExtension(String extension) {
        if (extension.isEmpty()) return null;
        for (Format format : FORMATS) if (format.extension.equals(extension)) return format.mime;
        return concreteType(MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension));
    }

    private static String toExtension(String mime) {
        for (Format format : FORMATS) if (format.mime.equals(mime)) return format.extension;
        return MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
    }

    private static final Pattern PACKAGE = Pattern.compile(
        "(?i)\\.(?:ly(?:cards|transcript|task|proof|explode|3d|py)\\.json|lyvault)$");

    private static String packageSuffix(String name) {
        var match = PACKAGE.matcher(name);
        return match.find() ? match.group() : "";
    }

    // A picker may strip the full extension, leave just ".json" or drop the final ".json".
    // Don't invent a document type from a generic JSON MIME type, or replace a different file type.
    private static String restorePackage(String name, String last, String title, String mime) {
        if (!packageSuffix(name).isEmpty()) return name;
        String suffix = packageSuffix(last);
        if (suffix.isEmpty()) suffix = packageSuffix(title);
        String ext = extension(name);
        if (suffix.isEmpty() && "application/json".equals(mime)
                && !ext.equals("ly3d") && !ext.equals("lypy")) suffix = packageSuffix(name + ".json");
        if (suffix.isEmpty()) return name;

        boolean vault = suffix.equalsIgnoreCase(".lyvault");
        String expected = vault ? "application/vnd.lingyuan.vault" : "application/json";
        if (mime != null && !mime.equals("text/plain") && !mime.equals(expected)) return name;
        if (ext.isEmpty()) return name.endsWith(".") ? name + suffix.substring(1) : name + suffix;
        if (ext.equals("bin") || ext.equals("tmp") || (!vault && ext.equals("json"))) {
            return name.substring(0, name.lastIndexOf('.')) + suffix;
        }
        return suffix.equalsIgnoreCase("." + ext + ".json") ? name + ".json" : name;
    }

    static String safeName(String input) {
        String name = input.replaceAll("[\\p{Cc}\\p{Cf}\\p{Cs}<>:\"/\\\\|?*]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) return "灵元文件";
        if (name.codePointCount(0, name.length()) <= 60) return name;
        // The intake screen routes on the entire compound suffix, not just the final ".json".
        int keep = Math.max(12, packageSuffix(name).length());
        int head = name.offsetByCodePoints(0, 59 - keep);
        int tail = name.offsetByCodePoints(name.length(), -keep);
        BreakIterator characters = BreakIterator.getCharacterInstance(Locale.ROOT);
        characters.setText(name);
        if (!characters.isBoundary(head)) head = characters.preceding(head);
        if (!characters.isBoundary(tail)) tail = characters.following(tail);
        return name.substring(0, head) + "…" + name.substring(tail);
    }

    private static String extension(String name) {
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String leaf(String raw) {
        if (raw == null) return "";
        String name = raw.substring(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1).trim();
        return name.equals(".") || name.equals("..") ? "" : name;
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0 && !cursor.isNull(column)) return leaf(cursor.getString(column));
            }
        } catch (RuntimeException unavailable) {
            // A provider can reject metadata queries while granting access to the file.
        }
        return "";
    }

    static DocumentInfo read(ContentResolver resolver, Uri uri, String title, String declared, int sequence) {
        String name = displayName(resolver, uri);
        String suggested = leaf(title);
        if (name.isEmpty()) name = suggested;
        // The last segment can be a document ID like primary:Downloads/report.csv or an opaque token.
        String last = leaf(uri.getLastPathSegment());
        last = last.substring(last.lastIndexOf(':') + 1);
        if (name.isEmpty() && last.lastIndexOf('.') > 0) name = last;
        if (name.isEmpty()) name = sequence > 0 ? "灵元文件 " + sequence : "灵元文件";

        String mime = null;
        try {
            mime = concreteType(resolver.getType(uri));
        } catch (RuntimeException unavailable) {
            // File names and the sending app can still supply a type.
        }

        String reported = concreteType(declared);
        name = restorePackage(name, last, suggested, mime == null ? reported : mime);
        String ext = extension(name);
        boolean generic = ext.equals("bin") || ext.equals("tmp");
        boolean dated = ext.matches("[0-9][0-9 _:-]*");
        String inferred = fromExtension(ext);
        // Some file managers supply an opaque title and an exact MIME type only on the intent.
        if ((ext.isEmpty() || generic) && (mime == null || "text/plain".equals(mime)) && previewType(reported)) {
            mime = reported;
        }
        if (inferred == null && (ext.isEmpty() || generic || dated)) {
            String hint = isAudioOrCaption(reported) ? reported : fromExtension(extension(last));
            if (hint == null) hint = fromExtension(extension(suggested));
            if (ext.isEmpty() || isAudioOrCaption(hint)) inferred = hint;
        }
        if (mime == null || ("text/plain".equals(mime) && inferred != null &&
                (inferred.startsWith("text/") || "image/svg+xml".equals(inferred) || isAudioOrCaption(inferred)))) {
            mime = inferred;
        }
        if (mime == null) mime = reported;
        // Recorder titles sometimes end in a date such as "2026.12.28" or a generic ".bin".
        if (mime != null && (ext.isEmpty() || (isAudioOrCaption(mime) && (generic || dated))
                || (generic && previewType(mime)))) {
            String extension = toExtension(mime);
            if (extension != null) {
                if (generic) name = name.substring(0, name.lastIndexOf('.'));
                name += (name.endsWith(".") ? "" : ".") + extension;
            }
        }
        return new DocumentInfo(name, mime == null ? BINARY : mime);
    }

    private static boolean previewType(String mime) {
        return "image/svg+xml".equals(mime) || "text/html".equals(mime)
            || "text/markdown".equals(mime);
    }

    static boolean isAudioOrCaption(String mime) {
        return mime != null && (mime.startsWith("audio/") || mime.equals("application/x-subrip")
            || mime.equals("text/vtt"));
    }

    boolean isAudio() {
        if (mime.startsWith("audio/")) return true;
        String inferred = fromExtension(extension(name));
        return inferred != null && inferred.startsWith("audio/");
    }
}
