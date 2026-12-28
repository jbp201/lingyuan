package com.lingyuan.workbench;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.ReaderException;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.EnumMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Reads a single QR payload locally. Pairing validation belongs to the shared protocol parser. */
public final class PairScannerActivity extends AppCompatActivity {
    private final ExecutorService images = Executors.newSingleThreadExecutor();
    private DecoratedBarcodeView camera;
    private TextView status;
    private Button album;
    private boolean resumed;
    private boolean loading;
    private boolean completed;
    private final ActivityResultLauncher<String> permission =
        registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (granted) startCamera();
            else status.setText("未开启相机权限，仍可从相册选择配对二维码。");
        });
    private final ActivityResultLauncher<PickVisualMediaRequest> picker =
        registerForActivityResult(new ActivityResultContracts.PickVisualMedia(), uri -> {
            if (uri == null) {
                startCamera();
                return;
            }
            loading = true;
            camera.pause();
            album.setEnabled(false);
            status.setText("正在本机识别二维码…");
            images.execute(() -> readImage(uri));
        });

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        EdgeToEdge.enable(this);
        var bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(21, 22, 34));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            var system = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(system.left, system.top, system.right, system.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        TextView heading = text("连接灵元电脑端", 20);
        root.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        camera = new DecoratedBarcodeView(this);
        camera.getBarcodeView().setDecoderFactory(
            new DefaultDecoderFactory(Collections.singletonList(BarcodeFormat.QR_CODE)));
        camera.setStatusText("");
        camera.decodeSingle(result -> complete(result.getText()));
        root.addView(camera, new LinearLayout.LayoutParams(-1, 0, 1));
        status = text("将电脑上显示的配对二维码放入取景框。", 15);
        root.addView(status, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout actions = new LinearLayout(this);
        Button cancel = button("取消");
        cancel.setOnClickListener(view -> finish());
        album = button("从相册选择");
        album.setOnClickListener(view -> picker.launch(new PickVisualMediaRequest.Builder()
            .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE).build()));
        actions.addView(cancel, new LinearLayout.LayoutParams(0, -2, 1));
        actions.addView(album, new LinearLayout.LayoutParams(0, -2, 1));
        root.addView(actions, new LinearLayout.LayoutParams(-1, -2));
        setContentView(root);
        if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            status.setText("未检测到相机，请从相册选择配对二维码。");
            camera.setVisibility(View.INVISIBLE);
        } else if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            permission.launch(Manifest.permission.CAMERA);
        }
    }

    private TextView text(String label, float size) {
        TextView text = new TextView(this);
        text.setText(label);
        text.setTextColor(Color.WHITE);
        text.setTextSize(size);
        text.setGravity(Gravity.CENTER);
        int padding = Math.round(20 * getResources().getDisplayMetrics().density);
        text.setPadding(padding, padding, padding, padding);
        return text;
    }

    private Button button(String label) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextSize(16);
        button.setTextColor(Color.rgb(150, 248, 226));
        return button;
    }

    private void startCamera() {
        if (resumed && !loading && !completed && camera.getVisibility() == View.VISIBLE &&
            checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            camera.resume();
        }
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        startCamera();
    }

    @Override protected void onPause() {
        resumed = false;
        camera.pause();
        super.onPause();
    }

    private void complete(String raw) {
        if (completed || isDestroyed() || isFinishing() || raw == null || raw.trim().isEmpty()) return;
        completed = true;
        setResult(Activity.RESULT_OK, new Intent().putExtra("value", raw));
        finish();
    }

    private void readImage(Uri uri) {
        try {
            String raw = decode(uri);
            runOnUiThread(() -> complete(raw));
        } catch (IOException | ReaderException | RuntimeException failure) {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                loading = false;
                album.setEnabled(true);
                status.setText("未识别到二维码，请选择清晰、完整的图片再试。");
                startCamera();
            });
        }
    }

    private String decode(Uri uri) throws IOException, ReaderException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream stream = getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(stream, null, options);
        }
        int longest = Math.max(options.outWidth, options.outHeight);
        if (longest <= 0) throw new IOException("Invalid image");
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (longest / options.inSampleSize > 2048) options.inSampleSize *= 2;
        Bitmap bitmap;
        try (InputStream stream = getContentResolver().openInputStream(uri)) {
            bitmap = BitmapFactory.decodeStream(stream, null, options);
        }
        if (bitmap == null) throw new IOException("Unreadable image");
        int width = bitmap.getWidth();
        int height = bitmap.getHeight();
        int[] pixels = new int[width * height];
        bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
        bitmap.recycle();
        LuminanceSource image = new RGBLuminanceSource(width, height, pixels);
        EnumMap<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER, true);
        QRCodeReader reader = new QRCodeReader();
        try {
            return reader.decode(new BinaryBitmap(new HybridBinarizer(image)), hints).getText();
        } catch (ReaderException normal) {
            return reader.decode(new BinaryBitmap(new HybridBinarizer(image.invert())), hints).getText();
        }
    }

    @Override protected void onDestroy() {
        images.shutdownNow();
        super.onDestroy();
    }
}
