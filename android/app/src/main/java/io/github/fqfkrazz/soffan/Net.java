package io.github.fqfkrazz.soffan;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Calls that the page may not make itself. Seerr does not let web pages in, and its session is a cookie. On a Samsung
 * TV a small bridge deals with that (app/service/bridge.js). Here the calls go out directly, so nothing has to listen
 * on the network. The same calls are let through as there.
 */
final class Net {
    private static final int TIMEOUT = 20000;
    private static final int MOST = 20 * 1024 * 1024;
    private static final int MOST_PROBED = 20000; // longer answers are something else than what is looked for
    private static final int MOST_SENT = 10 * 1024;

    private static final Pattern GET = Pattern.compile("/api/v1/(?:auth/me|status|discover/(?:trending|tv|movies)|discover/(?:tv|movies)/upcoming"
        + "|genres/(?:movie|tv)|search|(?:movie|tv)/\\d+(?:/(?:recommendations|ratings|ratingscombined))?|request)");
    private static final Pattern POST = Pattern.compile("/api/v1/(?:auth/(?:jellyfin|logout)|auth/jellyfin/quickconnect/(?:initiate|authenticate)|request)");
    private static final Pattern PRINTABLE = Pattern.compile("[\\x21-\\x7e]+");
    private static final Pattern TOKEN = Pattern.compile("[\\w%.+/=-]{1,500}");
    private static final Pattern COOKIE = Pattern.compile("^connect\\.sid=([^;]+)");

    private static final Pattern AT_HOME = Pattern.compile("(?:10|127|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))(?:\\.\\d{1,3}){2,3}:(?:8096|5055|5056)");
    private static final Map<String, String> PROBES = Map.of("8096", "/System/Info/Public", "5055", "/api/v1/status", "5056", "/soffan");

    private Net() { }

    /** { seerr, method, path, token, body } gives { status, body, token }. Status 502 is that Seerr cannot be reached. */
    static JSONObject seerr(JSONObject ask) {
        String method = ask.optString("method");
        String path = ask.optString("path");
        String token = ask.optString("token");
        byte[] body = ask.has("body") ? ask.optString("body").getBytes(StandardCharsets.UTF_8) : null;
        String plain = path.split("\\?", 2)[0];
        boolean allowed = PRINTABLE.matcher(path).matches() && (body == null || body.length <= MOST_SENT)
            && ("GET".equals(method) ? GET.matcher(plain).matches() : "POST".equals(method) && POST.matcher(plain).matches());
        if (!allowed) return result(404, "{\"message\":\"Not forwarded\"}", null);

        HttpURLConnection call = null;
        try {
            URL url = new URL(ask.optString("seerr").replaceAll("/+$", "") + path);
            if (!url.getProtocol().equals("http") && !url.getProtocol().equals("https")) throw new IOException("bad address");
            call = (HttpURLConnection) url.openConnection();
            call.setRequestMethod(method);
            call.setInstanceFollowRedirects(false);
            call.setUseCaches(false);
            call.setConnectTimeout(TIMEOUT);
            call.setReadTimeout(TIMEOUT);
            call.setRequestProperty("Accept", "application/json");
            if (TOKEN.matcher(token).matches()) call.setRequestProperty("Cookie", "connect.sid=" + token);
            if (method.equals("POST")) {
                // Android may otherwise send it again by itself, on a connection that turned out to be closed.
                call.setRequestProperty("Connection", "close");
                call.setDoOutput(true);
                byte[] data = body == null ? new byte[0] : body;
                if (data.length > 0) call.setRequestProperty("Content-Type", "application/json");
                call.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = call.getOutputStream()) {
                    out.write(data);
                }
            }
            int status = call.getResponseCode();
            String answer = read(call, status, MOST);
            return result(status, answer, sessionIn(call.getHeaderFields().get("Set-Cookie")));
        } catch (IOException | RuntimeException e) {
            JSONObject problem = new JSONObject();
            try {
                problem.put("message", "The bridge cannot reach Seerr.").put("reason", e.getClass().getSimpleName());
            } catch (JSONException none) { /* cannot happen */ }
            return result(502, problem.toString(), null);
        } finally {
            if (call != null) call.disconnect();
        }
    }

    private static String sessionIn(List<String> cookies) {
        if (cookies == null) return null;
        for (String cookie : cookies) {
            Matcher found = COOKIE.matcher(cookie);
            if (found.find()) return found.group(1);
        }
        return null;
    }

    /** { address, path, ms } gives { status, body }. Only for finding servers at home, see app/js/network.js. */
    static JSONObject probe(JSONObject ask) {
        String address = ask.optString("address");
        String path = ask.optString("path");
        if (!AT_HOME.matcher(address).matches() || !path.equals(PROBES.get(address.substring(address.indexOf(':') + 1)))) return result(0, "", null);
        int ms = Math.max(100, Math.min(5000, ask.optInt("ms")));
        HttpURLConnection call = null;
        try {
            call = (HttpURLConnection) new URL("http://" + address + path).openConnection();
            call.setInstanceFollowRedirects(false);
            call.setUseCaches(false);
            call.setConnectTimeout(ms);
            call.setReadTimeout(ms);
            int status = call.getResponseCode();
            return result(status, read(call, status, MOST_PROBED), null);
        } catch (IOException | RuntimeException e) {
            return result(0, "", null);
        } finally {
            if (call != null) call.disconnect();
        }
    }

    private static String read(HttpURLConnection call, int status, int most) throws IOException {
        try (InputStream in = status >= 400 ? call.getErrorStream() : call.getInputStream()) {
            if (in == null) return "";
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            for (int n = in.read(part); n != -1; n = in.read(part)) {
                all.write(part, 0, n);
                if (all.size() > most) throw new IOException("too long");
            }
            return new String(all.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static JSONObject result(int status, String body, String token) {
        try {
            return new JSONObject().put("status", status).put("body", body).put("token", token);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** The TV's own address on the home network, or "". */
    static String homeAddress() {
        try {
            for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (net.isLoopback() || !net.isUp() || net.isPointToPoint()) continue;
                for (InetAddress address : Collections.list(net.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) return address.getHostAddress();
                }
            }
        } catch (SocketException | NullPointerException e) { /* not connected */ }
        return "";
    }
}
