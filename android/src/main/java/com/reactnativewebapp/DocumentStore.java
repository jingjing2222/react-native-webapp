package com.reactnativewebapp;

import android.util.LruCache;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

final class DocumentStore {
  static final int MAX_BYTES = 16 * 1024 * 1024;
  private static final String DIGITS = "0123456789abcdef";

  static final class Document {
    final String url;
    final byte[] bytes;

    Document(String url, byte[] bytes) {
      this.url = url;
      this.bytes = bytes;
    }
  }

  private final LruCache<String, Document> entries = new LruCache<>(32 * 1024 * 1024) {
    @Override protected int sizeOf(String key, Document document) {
      return document.bytes.length + 1024;
    }
  };

  Document get(String id) {
    return entries.get(id);
  }

  void clear() {
    entries.evictAll();
  }

  WritableMap put(String url, byte[] bytes, int limit) throws Exception {
    if (bytes.length == 0 || bytes.length > Math.min(MAX_BYTES, limit)) {
      throw new IllegalArgumentException("Empty or oversized document");
    }
    // Reject malformed UTF-8 before exposing an opaque handle for execution.
    StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes));
    byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
    StringBuilder hex = new StringBuilder(64);
    for (byte b : digest) {
      hex.append(DIGITS.charAt((b & 0xff) >>> 4)).append(DIGITS.charAt(b & 15));
    }
    String id = UUID.randomUUID().toString();
    entries.put(id, new Document(url, bytes));
    WritableMap ref = Arguments.createMap();
    ref.putString("id", id);
    ref.putString("sha256", hex.toString());
    ref.putInt("size", bytes.length);
    return ref;
  }
}
