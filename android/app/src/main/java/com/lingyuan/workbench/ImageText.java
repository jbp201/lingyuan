package com.lingyuan.workbench;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Rect;
import android.media.ExifInterface;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import java.io.File;
import java.io.IOException;

/** The bundled Chinese recognizer also reads Latin characters. No external OCR endpoint. */
final class ImageText {
    private ImageText() {}

    private record Reading(Text text, int width, int height) {}
    static final class TooDense extends IOException {}

    static String read(File file) throws Exception {
        return recognize(file).text().getText().trim();
    }

    static JSObject layout(File file) throws Exception {
        Reading reading = recognize(file);
        var tokens = new JSArray();
        int word = 0;
        for (var block : reading.text().getTextBlocks()) {
            for (var line : block.getLines()) {
                if (line.getElements().isEmpty()) {
                    append(tokens, ++word, line.getText(), line.getBoundingBox(), null, line.getConfidence());
                }
                for (var element : line.getElements()) {
                    word++;
                    var box = element.getBoundingBox();
                    var symbols = element.getSymbols();
                    // Some recognizer versions only give a box for the entire element. Never
                    // invent evenly spaced characters or lose spaces in a partially segmented word.
                    var joined = new StringBuilder();
                    boolean usable = !symbols.isEmpty();
                    for (var symbol : symbols) {
                        Rect bounds = symbol.getBoundingBox();
                        if (bounds == null || bounds.isEmpty()) usable = false;
                        joined.append(symbol.getText());
                    }
                    if (usable && element.getText().contentEquals(joined)) {
                        for (var symbol : symbols) {
                            append(tokens, word, symbol.getText(), symbol.getBoundingBox(), box, element.getConfidence());
                        }
                    } else {
                        append(tokens, word, element.getText(), box, null, element.getConfidence());
                    }
                }
            }
        }
        return new JSObject().put("width", reading.width()).put("height", reading.height()).put("tokens", tokens);
    }

    private static void append(JSArray tokens, int word, String text, Rect box, Rect parent, float confidence)
            throws TooDense {
        if (box == null || box.isEmpty() || text.isEmpty()) return;
        if (tokens.length() >= 12_000) throw new TooDense();
        // A decimal point and its digits share the vertical extent of the enclosing word.
        Rect row = parent != null && !parent.isEmpty() ? parent : box;
        var token = new JSObject().put("text", text).put("word", word)
            .put("x0", box.left).put("x1", box.right).put("y0", row.top).put("y1", row.bottom);
        if (confidence > 0 && confidence <= 1) token.put("confidence", confidence);
        tokens.put(token);
    }

    private static Reading recognize(File file) throws Exception {
        Bitmap bitmap = decode(file);
        try {
            TextRecognizer client = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
            try {
                int rotation = Build.VERSION.SDK_INT >= 28 ? 0 : rotation(file);
                InputImage input = InputImage.fromBitmap(bitmap, rotation);
                Text text = Tasks.await(client.process(input));
                boolean sideways = rotation == 90 || rotation == 270;
                return new Reading(text, sideways ? bitmap.getHeight() : bitmap.getWidth(),
                    sideways ? bitmap.getWidth() : bitmap.getHeight());
            } finally {
                client.close();
            }
        } finally {
            bitmap.recycle();
        }
    }

    private static double scale(int width, int height) {
        double byEdge = 4096.0 / Math.max(width, height);
        double byArea = Math.sqrt(5_500_000.0 / ((double) width * height));
        return Math.min(1, Math.min(byEdge, byArea));
    }

    private static Bitmap decode(File file) throws IOException {
        if (Build.VERSION.SDK_INT >= 28) {
            // ImageDecoder applies EXIF rotation before producing the bitmap.
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(file), (decoder, info, source) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int width = info.getSize().getWidth();
                int height = info.getSize().getHeight();
                double factor = scale(width, height);
                if (factor < 1) {
                    decoder.setTargetSize(Math.max(1, (int) (width * factor)),
                        Math.max(1, (int) (height * factor)));
                }
            });
        }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), options);
        if (options.outWidth <= 0 || options.outHeight <= 0) throw new IOException("Invalid image");
        double factor = scale(options.outWidth, options.outHeight);
        options.inSampleSize = 1;
        while (1.0 / options.inSampleSize > factor) options.inSampleSize *= 2;
        options.inJustDecodeBounds = false;
        Bitmap result = BitmapFactory.decodeFile(file.getPath(), options);
        if (result == null) throw new IOException("Unreadable image");
        return result;
    }

    private static int rotation(File file) {
        try {
            ExifInterface exif = new ExifInterface(file.getAbsolutePath());
            return switch (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL)) {
                case ExifInterface.ORIENTATION_ROTATE_90 -> 90;
                case ExifInterface.ORIENTATION_ROTATE_180 -> 180;
                case ExifInterface.ORIENTATION_ROTATE_270 -> 270;
                default -> 0;
            };
        } catch (IOException ignored) {
            return 0;
        }
    }
}
