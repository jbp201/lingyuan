package com.lingyuan.workbench;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.media.ExifInterface;
import android.os.Build;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import java.io.File;
import java.io.IOException;

/** The bundled Chinese recognizer also reads Latin characters. No external OCR endpoint. */
final class ImageText {
    private ImageText() {}

    static String read(File file) throws Exception {
        Bitmap bitmap = decode(file);
        try {
            TextRecognizer client = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
            try {
                int rotation = Build.VERSION.SDK_INT >= 28 ? 0 : rotation(file);
                InputImage input = InputImage.fromBitmap(bitmap, rotation);
                return Tasks.await(client.process(input)).getText().trim();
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
