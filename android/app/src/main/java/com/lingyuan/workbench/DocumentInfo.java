package com.lingyuan.workbench;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.util.Locale;

/** Display metadata is optional. Some cloud providers only implement opening a stream. */
record DocumentInfo(String name, String mime) {
    static final String BINARY = "application/octet-stream";

    // Keep the extensions used by the import screen stable across Android MIME databases.
    private record Format(String extension, String mime) {}
    private static final Format[] FORMATS = {
        new Format("lywork", "application/vnd.lingyuan.work"),
        new Format("lyboard", "application/vnd.lingyuan.board"),
        new Format("lyvault", "application/vnd.lingyuan.vault"),
        new Format("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        new Format("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        new Format("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
        new Format("txt", "text/plain"),
        new Format("md", "text/markdown"),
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
        if (name.isEmpty()) name = leaf(title);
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
        int dot = name.lastIndexOf('.');
        String hint = dot >= 0 ? name : last;
        int suffix = hint.lastIndexOf('.');
        if (suffix > 0) {
            String inferred = fromExtension(hint.substring(suffix + 1).toLowerCase(Locale.ROOT));
            if (mime == null || ("text/plain".equals(mime) && inferred != null && inferred.startsWith("text/"))) {
                mime = inferred;
            }
        }
        if (mime == null) mime = concreteType(declared);
        if (dot < 0 && mime != null) {
            String extension = toExtension(mime);
            if (extension != null) name += "." + extension;
        }
        return new DocumentInfo(name, mime == null ? BINARY : mime);
    }
}
