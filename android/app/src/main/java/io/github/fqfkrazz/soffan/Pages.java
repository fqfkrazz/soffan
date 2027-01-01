package io.github.fqfkrazz.soffan;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import android.util.Base64;

/**
 * The files of the app, as if they came from a web address. Nothing listens there: the calls never leave the WebView.
 * Trailers have an address of their own, so that YouTube's script is kept apart from the app.
 */
final class Pages {
    static final String HOST = "soffan.localhost";
    static final String ORIGIN = "http://" + HOST;
    private static final String TRAILERS = "trailer.soffan.localhost";

    // The same as in desktop/main.js.
    private static final String POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; "
        + "img-src 'self' http: https: data: blob:; media-src 'self' http: https: blob:; connect-src 'self' http: https:; "
        + "frame-src http://" + TRAILERS + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    private static final Pattern NAME = Pattern.compile("/(?:[\\w-]+/)*[\\w-]+\\.(html|js|css|svg|png|mp3)");
    private static final Pattern TRAILER = Pattern.compile("/trailer/([\\w-]{6,20})");
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d{1,9})-(\\d{0,9})");
    private static final Map<String, String> TYPES = new HashMap<>();

    static {
        TYPES.put("html", "text/html");
        TYPES.put("js", "text/javascript");
        TYPES.put("css", "text/css");
        TYPES.put("svg", "image/svg+xml");
        TYPES.put("png", "image/png");
        TYPES.put("mp3", "audio/mpeg");
    }

    private final AssetManager assets;
    private final Supplier<JSONObject> start;

    /** start gives what host.js has to know from the start. */
    Pages(Context context, Supplier<JSONObject> start) {
        this.assets = context.getAssets();
        this.start = start;
    }

    /** The answer to a call from the WebView, or null for it to go out on the network. */
    WebResourceResponse answer(WebResourceRequest request) {
        Uri url = request.getUrl();
        String host = url.getHost();
        boolean trailer = TRAILERS.equals(host);
        if (!trailer && !HOST.equals(host)) return null;
        if (!"GET".equals(request.getMethod()) || url.getPath() == null) return nothing();
        try {
            return trailer ? trailer(url.getPath()) : file(url.getPath(), request);
        } catch (IOException e) {
            return nothing();
        }
    }

    private WebResourceResponse file(String path, WebResourceRequest request) throws IOException {
        // What a Samsung TV provides itself is where the app gets to know what it runs on.
        if (path.equals("/$WEBAPIS/webapis/webapis.js")) {
            String script = "window.SoffanStart = " + start.get().toString().replace("\u2028", "").replace("\u2029", "") + ";\n" + text("host.js");
            return response("js", script.getBytes(StandardCharsets.UTF_8), 0, -1);
        }
        Matcher name = NAME.matcher(path);
        if (!name.matches()) return nothing();
        byte[] data = read("app" + path);
        String wanted = null;
        for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
            if (header.getKey().equalsIgnoreCase("Range")) wanted = header.getValue();
        }
        // Sound is asked for in parts, and could not start over again otherwise.
        Matcher range = RANGE.matcher(wanted == null ? "" : wanted);
        if (!range.matches()) return response(name.group(1), data, 0, -1);
        int from = Integer.parseInt(range.group(1));
        int to = range.group(2).isEmpty() ? data.length - 1 : Math.min(Integer.parseInt(range.group(2)), data.length - 1);
        return from > to ? nothing() : response(name.group(1), data, from, to);
    }

    /** to is -1 for all of it. */
    private static WebResourceResponse response(String kind, byte[] data, int from, int to) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", POLICY);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store"); // it is here already, and a new version must not meet an old one
        headers.put("Accept-Ranges", "bytes");
        boolean part = to >= 0;
        if (part) headers.put("Content-Range", "bytes " + from + "-" + to + "/" + data.length);
        byte[] body = part ? Arrays.copyOfRange(data, from, to + 1) : data;
        headers.put("Content-Length", String.valueOf(body.length));
        return new WebResourceResponse(TYPES.get(kind), kind.equals("png") || kind.equals("mp3") ? null : "utf-8",
            part ? 206 : 200, part ? "Partial Content" : "OK", headers, new ByteArrayInputStream(body));
    }

    /** The page with YouTube's player. It is the one that the bridge has (app/service/bridge.js), see prepare.js. */
    private WebResourceResponse trailer(String path) throws IOException {
        Matcher id = TRAILER.matcher(path);
        if (!id.matches()) return nothing();
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        String nonce = Base64.encodeToString(random, Base64.NO_WRAP);
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", text("trailer-policy.txt").trim().replace("{nonce}", nonce));
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        headers.put("Referrer-Policy", "strict-origin-when-cross-origin"); // YouTube refuses to play without a referrer
        String page = text("trailer.html").replace("{nonce}", nonce).replace("{id}", id.group(1));
        return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers, new ByteArrayInputStream(page.getBytes(StandardCharsets.UTF_8)));
    }

    private static WebResourceResponse nothing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private String text(String name) throws IOException {
        return new String(read(name), StandardCharsets.UTF_8);
    }

    private byte[] read(String name) throws IOException {
        try (InputStream in = assets.open(name)) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            for (int n = in.read(part); n != -1; n = in.read(part)) all.write(part, 0, n);
            return all.toByteArray();
        }
    }
}
