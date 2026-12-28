package com.lingyuan.workbench;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** One authenticated record per key. Neither credentials nor record names go into preferences. */
final class DeviceVault {
    private final String alias;
    private static final String PROVIDER = "AndroidKeyStore";
    private static final int IV_BYTES = 12;
    private final File directory;

    DeviceVault(Context context) {
        this(context, "vault", "com.lingyuan.workbench.storage.v1");
    }

    static DeviceVault notificationRoutes(Context context) {
        return new DeviceVault(context, "notice-routes", "com.lingyuan.workbench.notices.v1");
    }

    private DeviceVault(Context context, String folder, String alias) {
        directory = new File(context.getNoBackupFilesDir(), folder);
        this.alias = alias;
    }

    private SecretKey secretKey(boolean create) throws Exception {
        KeyStore keyStore = KeyStore.getInstance(PROVIDER);
        keyStore.load(null);
        if (keyStore.containsAlias(alias)) return (SecretKey) keyStore.getKey(alias, null);
        if (!create) throw new IllegalStateException("Device key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    private AtomicFile record(byte[] name) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(name);
        String encoded = android.util.Base64.encodeToString(digest,
            android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING);
        return new AtomicFile(new File(directory, encoded));
    }

    synchronized String read(String key) throws Exception {
        byte[] name = key.getBytes(StandardCharsets.UTF_8);
        AtomicFile file = record(name);
        byte[] stored;
        try {
            stored = file.readFully();
        } catch (FileNotFoundException absent) {
            if (file.getBaseFile().exists()) throw absent;
            return null;
        }
        if (stored.length < 1 + IV_BYTES + 16 || stored[0] != 1) {
            throw new IllegalStateException("Unreadable vault record");
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, secretKey(false),
            new GCMParameterSpec(128, stored, 1, IV_BYTES));
        cipher.updateAAD(name);
        byte[] plain = cipher.doFinal(stored, 1 + IV_BYTES, stored.length - 1 - IV_BYTES);
        try {
            return new String(plain, StandardCharsets.UTF_8);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    synchronized void write(String key, String value) throws Exception {
        byte[] name = key.getBytes(StandardCharsets.UTF_8);
        AtomicFile file = record(name);
        if (value == null) {
            file.delete();
            return;
        }
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IllegalStateException("Cannot create local vault");
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secretKey(true));
        cipher.updateAAD(name);
        byte[] iv = cipher.getIV();
        if (iv.length != IV_BYTES) throw new IllegalStateException("Unexpected IV length");
        byte[] plain = value.getBytes(StandardCharsets.UTF_8);
        FileOutputStream stream = null;
        try {
            byte[] ciphertext = cipher.doFinal(plain);
            stream = file.startWrite();
            stream.write(1);
            stream.write(iv);
            stream.write(ciphertext);
            file.finishWrite(stream);
        } catch (Exception error) {
            file.failWrite(stream);
            throw error;
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }
}
