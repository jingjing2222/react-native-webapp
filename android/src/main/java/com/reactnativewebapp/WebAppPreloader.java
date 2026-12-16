package com.reactnativewebapp;

import java.net.URI;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** Speculate on public, app-owned HTTPS screens before starting React Native. */
public final class WebAppPreloader {
  static final DownloadQueue QUEUE = new DownloadQueue(new DocumentDownload());
  private static final Pattern NAME = Pattern.compile("[!#$%&'*+.^_|~a-zA-Z0-9-]+");
  private static final Pattern FORBIDDEN = Pattern.compile(
      "authorization|proxy-.*|cookie2?|set-cookie|host|connection|content-length|content-encoding|"
      + "transfer-encoding|upgrade|te|trailer|expect|range|if-.*|sec-.*|origin|referer|"
      + "accept-encoding|x-http-method-override|__proto__");

  private WebAppPreloader() {}

  /** Returns immediately. True means admitted or already requested, not verified. */
  public static boolean preload(String url) {
    return preload(url, "default", Collections.emptyMap());
  }

  public static boolean preload(String url, String namespace, Map<String, String> headers) {
    return submit(url, namespace, headers, false);
  }

  /** Release the native interest. Active RN subscribers keep their transfer. */
  public static boolean cancel(String url) {
    return cancel(url, "default", Collections.emptyMap());
  }

  public static boolean cancel(String url, String namespace, Map<String, String> headers) {
    return submit(url, namespace, headers, true);
  }

  private static boolean submit(String raw, String namespace, Map<String, String> headers, boolean cancel) {
    if (raw == null || namespace == null || namespace.trim().isEmpty() || headers == null) return false;
    URI uri;
    try { uri = URI.create(raw); } catch (IllegalArgumentException ignored) { return false; }
    if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null
        || uri.getPort() > 65535 || uri.getPort() == 0) return false;
    String url = "https://" + uri.getHost().toLowerCase(Locale.ROOT)
        + (uri.getPort() == 443 || uri.getPort() == -1 ? "" : ":" + uri.getPort())
        + (uri.getRawPath().isEmpty() ? "/" : uri.getRawPath())
        + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
    Map<String, String> fields = new HashMap<>();
    for (Map.Entry<String, String> header : headers.entrySet()) {
      String name = header.getKey(), value = header.getValue();
      if (name == null || value == null || !NAME.matcher(name).matches()) return false;
      String key = name.toLowerCase(Locale.ROOT);
      if (FORBIDDEN.matcher(key).matches() || fields.containsKey(key)) return false;
      for (int i = 0; i < value.length(); i++) {
        if (value.charAt(i) < 32 || value.charAt(i) > 126) return false;
      }
      fields.put(key, value.trim());
    }
    fields.putIfAbsent("webapp-format", "inline-v1");
    if (fields.get("webapp-format").isEmpty()) return false;
    return cancel ? QUEUE.discard(url, namespace, fields, false) : QUEUE.preload(url, namespace, fields);
  }
}
