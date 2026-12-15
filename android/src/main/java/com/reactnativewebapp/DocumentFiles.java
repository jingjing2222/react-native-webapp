package com.reactnativewebapp;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Comparator;

/** A bounded directory owned by this library. All operations run on a serial IO queue. */
final class DocumentFiles {
  private static final int MAGIC = 0x524e5732; // RNW2
  private static final int METADATA_LIMIT = 64 * 1024;
  private static final int DIGEST_BYTES = 32;
  private static final char[] HEX = "0123456789abcdef".toCharArray();
  private final File root;
  private final long maxBytes;
  private final int maxFiles;

  DocumentFiles(File cacheDir) {
    this(new File(cacheDir, "react-native-webapp/v2"), 64L * 1024 * 1024, 128);
  }

  DocumentFiles(File root, long maxBytes, int maxFiles) {
    this.root = root;
    this.maxBytes = maxBytes;
    this.maxFiles = maxFiles;
  }

  static final class Saved {
    final String metadata;
    final byte[] body;

    Saved(String metadata, byte[] body) {
      this.metadata = metadata;
      this.body = body;
    }
  }

  static String sha256(byte[] bytes) throws NoSuchAlgorithmException {
    byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
    StringBuilder hex = new StringBuilder(64);
    for (byte b : digest) hex.append(HEX[(b >>> 4) & 15]).append(HEX[b & 15]);
    return hex.toString();
  }

  private File file(String key) throws NoSuchAlgorithmException {
    return new File(root, sha256(key.getBytes(StandardCharsets.UTF_8)) + ".rnwa");
  }

  // The optional 304 overlay is bound to the original manifest. A crash
  // between replacing a document and deleting its overlay is harmless.
  private static File overlay(File target) {
    return new File(target.getPath() + ".meta");
  }

  private static String decode(byte[] bytes) throws IOException {
    return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
  }

  private static String effectiveMetadata(File target, byte[] base) throws Exception {
    File update = overlay(target);
    try (DataInputStream in = new DataInputStream(new FileInputStream(update))) {
      long size = update.length() - DIGEST_BYTES;
      if (size < 1 || size > METADATA_LIMIT) throw new IOException("Invalid web app metadata size");
      byte[] digest = new byte[DIGEST_BYTES];
      in.readFully(digest);
      if (Arrays.equals(digest, MessageDigest.getInstance("SHA-256").digest(base))) {
        byte[] bytes = new byte[(int) size];
        in.readFully(bytes);
        return decode(bytes);
      }
    } catch (FileNotFoundException missing) {
      if (update.exists()) throw missing;
    }
    return decode(base);
  }

  private static byte[] readHeader(DataInputStream input, long length, int limit) throws IOException {
    if (length <= 8 || length > 8L + METADATA_LIMIT + limit || input.readInt() != MAGIC) {
      throw new IOException("Invalid web app file");
    }
    int count = input.readInt();
    long remaining = length - 8L - count;
    if (count < 1 || count > METADATA_LIMIT || remaining < 1 || remaining > limit) {
      throw new IOException("Invalid web app file lengths");
    }
    byte[] metadata = new byte[count];
    input.readFully(metadata);
    return metadata;
  }

  Saved read(String key, int limit) throws Exception {
    File target = file(key);
    try (FileInputStream raw = new FileInputStream(target);
        DataInputStream input = new DataInputStream(raw)) {
      long length = raw.getChannel().size();
      byte[] metadata = readHeader(input, length, limit);
      byte[] body = new byte[(int) (length - 8L - metadata.length)];
      input.readFully(body);
      String text = effectiveMetadata(target, metadata);
      // Updating a recency hint may fail if the OS reclaimed the file mid-read.
      target.setLastModified(System.currentTimeMillis());
      return new Saved(text, body);
    } catch (FileNotFoundException missing) {
      if (target.exists()) throw missing;
      return null;
    }
  }

  private byte[] current(File target, String expected) throws Exception {
    try (FileInputStream raw = new FileInputStream(target);
        DataInputStream input = new DataInputStream(raw)) {
      byte[] base = readHeader(input, raw.getChannel().size(), Integer.MAX_VALUE);
      return expected.equals(effectiveMetadata(target, base)) ? base : null;
    } catch (FileNotFoundException missing) {
      if (target.exists()) throw missing;
      return null;
    }
  }

  boolean matches(String key, String expected) throws Exception {
    return expected.isEmpty() || current(file(key), expected) != null;
  }

  boolean updateMetadata(String key, String expected, String metadata) throws Exception {
    File target = file(key);
    byte[] base = current(target, expected);
    if (base == null) return false;
    byte[] text = metadata.getBytes(StandardCharsets.UTF_8);
    if (text.length < 1 || text.length > METADATA_LIMIT ||
        target.length() + DIGEST_BYTES + text.length > maxBytes) {
      throw new IOException("Invalid web app metadata size");
    }
    commit(overlay(target), MessageDigest.getInstance("SHA-256").digest(base), text);
    target.setLastModified(System.currentTimeMillis());
    trim(target);
    return true;
  }

  void write(String key, String metadata, byte[] body) throws Exception {
    byte[] text = metadata.getBytes(StandardCharsets.UTF_8);
    if (text.length < 1 || text.length > METADATA_LIMIT || body.length < 1 ||
        8L + text.length + body.length > maxBytes) {
      throw new IOException("Invalid web app record size");
    }
    if (!root.isDirectory() && !root.mkdirs() && !root.isDirectory()) {
      throw new IOException("Cannot create web app cache");
    }
    File target = file(key);
    byte[] header = ByteBuffer.allocate(8 + text.length)
        .putInt(MAGIC).putInt(text.length).put(text).array();
    commit(target, header, body);
    overlay(target).delete();
    trim(target);
  }

  private void commit(File target, byte[] header, byte[] body) throws IOException {
    File scratch = File.createTempFile("rnwa-", ".tmp", root);
    try {
      try (FileOutputStream stream = new FileOutputStream(scratch);
          DataOutputStream output = new DataOutputStream(stream)) {
        output.write(header);
        output.write(body);
        output.flush();
        stream.getFD().sync();
      }
      // Same-directory rename on Android atomically replaces the old inode.
      if (!scratch.renameTo(target)) throw new IOException("Cannot commit web app file");
    } finally {
      if (scratch.exists()) scratch.delete();
    }
  }

  void remove(String key) throws Exception {
    File target = file(key);
    if (!target.delete() && target.exists()) throw new IOException("Cannot remove web app file");
    overlay(target).delete();
  }

  private void trim(File keep) {
    File[] files = root.listFiles();
    if (files == null) return;
    Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed());
    long bytes = keep.length() + overlay(keep).length();
    int count = 1;
    long expired = System.currentTimeMillis() - 3600000L;
    for (File file : files) {
      if (keep.equals(file) || !file.isFile()) continue;
      if (file.getName().endsWith(".tmp") && file.lastModified() < expired) file.delete();
      if (file.getName().endsWith(".rnwa.meta") &&
          !new File(root, file.getName().substring(0, file.getName().length() - 5)).exists()) {
        file.delete();
      }
      if (!file.getName().endsWith(".rnwa")) continue;
      File update = overlay(file);
      long size = file.length() + update.length();
      if (count >= maxFiles || bytes + size > maxBytes) {
        file.delete();
        update.delete();
      } else {
        count++;
        bytes += size;
      }
    }
  }
}
