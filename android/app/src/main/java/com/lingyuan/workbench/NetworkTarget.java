package com.lingyuan.workbench;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import okhttp3.ConnectionPool;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;

/** Public traffic uses the platform CA store. Only a numeric LAN destination can opt into pairing. */
final class NetworkTarget {
    private static final String DESKTOP_NAME = "lingyuan.local";
    private static final String PAIR_PATH = "/v1/hello";
    private static final String STATION = "tonkenbyg.com";

    final HttpUrl url;
    final boolean local;
    final boolean probe;
    final String method;
    private final String expected;
    private final JSObject headers;
    private final String body;
    private DesktopTrust trust;
    private final AtomicBoolean sent = new AtomicBoolean();
    String retryAfter;

    NetworkTarget(PluginCall call, String staged) throws Exception {
        String raw = call.getString("url", "");
        URI uri = new URI(raw);
        url = HttpUrl.get(raw);
        if (!url.isHttps() || uri.getRawUserInfo() != null || uri.getRawFragment() != null ||
            uri.getRawAuthority() == null || url.port() < 1) {
            throw new IllegalArgumentException("HTTPS required");
        }
        local = isLocal(url.host());
        String route = url.uri().getPath();
        if (route.matches("/(?:v1/tools/(?:search|fetch)|user/balance)/?") &&
            (!"api.deepseek.com".equals(url.host()) || url.port() != 443)) {
            throw new IllegalArgumentException("Official DeepSeek endpoint required");
        }
        method = call.getString("method", "").toUpperCase(Locale.ROOT);
        if (!method.matches("GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS")) {
            throw new IllegalArgumentException("Unsupported method");
        }
        headers = call.getObject("headers", new JSObject());
        body = call.getBoolean("staged", false) ? staged : call.getString("body");
        if (call.getBoolean("staged", false) && staged == null) {
            throw new IllegalArgumentException("Incomplete body");
        }
        expected = call.getString("pin");
        probe = call.getBoolean("probe", false);
        if (probe) {
            // Reject even empty body fields, query strings and path aliases before any I/O.
            if (!local || expected != null || !method.equals("GET") || headers.length() != 0 ||
                body != null || staged != null || !PAIR_PATH.equals(uri.getRawPath()) ||
                uri.getRawQuery() != null) {
                throw new IllegalArgumentException("Invalid discovery request");
            }
        } else if (local) {
            if (expected == null || !expected.matches("[0-9a-f]{64}")) {
                throw new IllegalArgumentException("Missing certificate pin");
            }
        } else if (expected != null) {
            throw new IllegalArgumentException("Unexpected certificate pin");
        }
    }

    // Background status requests cannot supply a URL, method, redirects, cookies or extra headers.
    // Reuse the same DNS restrictions and paired desktop certificate checks as interactive traffic.
    NetworkTarget(boolean lan, String host, int port, String pin, char[] ticket) {
        local = lan;
        if (lan && (host == null || !isLocal(host) || port < 1 || port > 65535 ||
                pin == null || !pin.matches("[0-9a-f]{64}"))) {
            throw new IllegalArgumentException("Invalid paired endpoint");
        }
        url = new HttpUrl.Builder().scheme("https").host(lan ? host : STATION).port(lan ? port : 443)
            .encodedPath(lan ? "/v1/relay/status" : "/lingyuan/api/v1/relay/status").build();
        expected = lan ? pin : null;
        probe = false;
        method = "GET";
        body = null;
        headers = new JSObject().put("Accept", "application/json")
            .put("Authorization", "Relay " + new String(ticket));
    }

    static boolean isLocal(String host) {
        String[] fields = host.split("\\.", -1);
        if (fields.length != 4) return false;
        for (String field : fields) {
            if (!field.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(field) > 255) return false;
        }
        int a = Integer.parseInt(fields[0]);
        int b = Integer.parseInt(fields[1]);
        return a == 10 || a == 192 && b == 168 || a == 172 && b >= 16 && b <= 31 ||
            a == 169 && b == 254;
    }

    static List<InetAddress> publicAddresses(String host) throws UnknownHostException {
        List<InetAddress> result = new ArrayList<>();
        for (InetAddress address : Dns.SYSTEM.lookup(host)) {
            byte[] ip = address.getAddress();
            boolean uniqueLocal = ip.length == 16 && (ip[0] & 0xfe) == 0xfc;
            if (!address.isLoopbackAddress() && !address.isAnyLocalAddress()
                && !address.isMulticastAddress() && !address.isLinkLocalAddress()
                && !address.isSiteLocalAddress() && !uniqueLocal) {
                result.add(address);
            }
        }
        if (result.isEmpty()) throw new UnknownHostException("Local connections require pairing");
        return result;
    }

    private void bindDesktop(OkHttpClient.Builder client) throws Exception {
        InetAddress address = InetAddress.getByName(url.host());
        trust = new DesktopTrust(expected, probe);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] {trust}, null);
        // Use a per-request pool and resolve only the desktop's certificate SAN to this exact IP.
        // No .local DNS lookup, cross-device connection reuse or hostname-verification exception.
        client.connectionPool(new ConnectionPool(0, 1, TimeUnit.SECONDS))
            .proxy(Proxy.NO_PROXY)
            .dns(host -> {
                if (!DESKTOP_NAME.equals(host)) throw new UnknownHostException();
                return Collections.singletonList(address);
            })
            .sslSocketFactory(context.getSocketFactory(), trust);
    }

    okhttp3.Call open(OkHttpClient base) throws Exception {
        OkHttpClient.Builder client = base.newBuilder();
        if (local) bindDesktop(client);
        if (probe) {
            client.connectTimeout(6, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS);
        }
        Request.Builder request = new Request.Builder().url(local
            ? url.newBuilder().host(DESKTOP_NAME).build() : url);
        boolean station = STATION.equals(url.host()) && url.port() == 443;
        if (!local) request.header("User-Agent", "Lingyuan/" + BuildConfig.VERSION_NAME + " (https://tonkenbyg.com/lingyuan/)");
        String contentType = null;
        for (Iterator<String> it = headers.keys(); it.hasNext();) {
            String name = it.next();
            String lower = name.toLowerCase(Locale.ROOT);
            if (lower.matches("host|connection|content-length|transfer-encoding|upgrade|proxy-.*")) {
                throw new IllegalArgumentException("Reserved HTTP header");
            }
            String value = headers.getString(name);
            // Cloud account and device credentials never belong on a model or LAN connection.
            if (!station && lower.matches("cookie|x-auth-session|new-api-user|x-lingyuan-device|x-lingyuan-key")) {
                continue;
            }
            if (lower.equals("origin") && (!station || !"https://tonkenbyg.com".equals(value))) continue;
            if (lower.equals("content-type")) contentType = value;
            request.header(name, value);
        }
        RequestBody data = null;
        if (body != null || method.matches("POST|PUT|PATCH")) {
            byte[] bytes = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
            data = RequestBody.create(bytes, contentType == null ? null : MediaType.parse(contentType));
        }
        request.method(method, data);
        client.addNetworkInterceptor(chain -> {
            if (!sent.compareAndSet(false, true)) throw new java.io.IOException("Duplicate request");
            Request outgoing = chain.request();
            if (probe) {
                outgoing = outgoing.newBuilder().removeHeader("User-Agent")
                    .removeHeader("Accept-Encoding").removeHeader("Connection").build();
            }
            okhttp3.Response reply = chain.proceed(outgoing);
            // OkHttp treats Retry-After: 0 specially for 503 even with connection retries off.
            // Preserve the original header for the caller, which owns any retry decision.
            if (reply.code() == 503 && "0".equals(reply.header("Retry-After"))) {
                retryAfter = "0";
                return reply.newBuilder().removeHeader("Retry-After").build();
            }
            return reply;
        });
        return client.build().newCall(request.build());
    }

    String observedPin() {
        return trust == null ? null : trust.observed;
    }

    private static final class DesktopTrust implements X509TrustManager {
        private final String expected;
        private final boolean probe;
        volatile String observed;

        DesktopTrust(String expected, boolean probe) {
            this.expected = expected;
            this.probe = probe;
        }

        @Override public void checkClientTrusted(X509Certificate[] chain, String type)
            throws CertificateException {
            throw new CertificateException("Client certificates are not supported");
        }

        @Override public void checkServerTrusted(X509Certificate[] chain, String type)
            throws CertificateException {
            if (chain == null || chain.length == 0) throw new CertificateException("Missing certificate");
            X509Certificate leaf = chain[0];
            leaf.checkValidity();
            try {
                // Each desktop creates its own self-signed certificate for lingyuan.local.
                leaf.verify(leaf.getPublicKey());
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(leaf.getEncoded());
                StringBuilder hex = new StringBuilder(64);
                for (byte b : digest) {
                    hex.append(Character.forDigit((b >>> 4) & 15, 16));
                    hex.append(Character.forDigit(b & 15, 16));
                }
                String actual = hex.toString();
                if (!probe && (expected == null || !MessageDigest.isEqual(
                    actual.getBytes(StandardCharsets.US_ASCII), expected.getBytes(StandardCharsets.US_ASCII)))) {
                    throw new CertificateException("Desktop certificate changed");
                }
                observed = actual;
            } catch (GeneralSecurityException problem) {
                throw new CertificateException("Desktop identity could not be verified", problem);
            }
        }

        @Override public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }
}
