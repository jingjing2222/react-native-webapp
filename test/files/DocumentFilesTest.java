package com.reactnativewebapp;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class DocumentFilesTest {
  static final String key = "../orders?tab=한글#test";
  static final String metadata = "{\"version\":2}";
  static final byte[] html = "<main>주문 🛍</main>".getBytes(StandardCharsets.UTF_8);

  interface Operation { void run() throws Exception; }

  static void reject(Operation op) throws Exception {
    try { op.run(); }
    catch (IOException e) { return; }
    throw new AssertionError("Expected IO failure");
  }

  public static void main(String[] args) throws Exception {
    File root = new File(args[0]);
    DocumentFiles files = new DocumentFiles(root, 200, 2);
    if (args.length > 1) {
      assert files.read(key, 100).metadata.equals("from-apple");
      assert Arrays.equals(files.read(key, 100).body, html);
      assert files.matches(key, "from-apple");
      files.remove(key);
      assert root.listFiles().length == 0;
      System.out.println("Java read the Apple record");
      return;
    }
    assert files.read(key, 100) == null;
    files.remove(key);
    for (String line : Files.readAllLines(new File("test/files/content-types.txt").toPath())) {
      assert DocumentType.accepts(line.substring(2)) == line.startsWith("1 ") : line;
    }
    files.write(key, metadata, html);
    File path = root.listFiles()[0];
    assert path.getName().matches("[a-f0-9]{64}\\.rnwa");
    assert files.read(key, html.length).metadata.equals(metadata);
    assert Arrays.equals(files.read(key, html.length).body, html);
    byte[] original = Files.readAllBytes(path.toPath());
    assert files.matches(key, "");
    assert files.matches(key, metadata);
    assert !files.matches(key, "older");
    assert !files.updateMetadata(key, "older", "late");
    assert files.updateMetadata(key, metadata, "첫 갱신");
    assert !files.updateMetadata(key, metadata, "late");
    assert files.updateMetadata(key, "첫 갱신", "second");
    assert !files.matches(key, metadata);
    assert files.matches(key, "second");
    assert files.read(key, 100).metadata.equals("second");
    assert Arrays.equals(Files.readAllBytes(path.toPath()), original);
    File sidecar = new File(path.getPath() + ".meta");
    byte[] stale = Files.readAllBytes(sidecar.toPath());
    reject(() -> files.updateMetadata(key, "second", new String(new char[150])));
    reject(() -> files.read(key, html.length - 1));
    reject(() -> files.write(key, metadata, new byte[201]));
    assert Arrays.equals(files.read(key, html.length).body, html);
    files.write(key, "updated", html);
    assert root.listFiles().length == 1;
    assert files.read(key, 100).metadata.equals("updated");
    Files.write(sidecar.toPath(), stale);
    assert files.read(key, 100).metadata.equals("updated");
    assert sidecar.delete();
    // A well-formed record from a different format must still be a miss.
    byte[] otherVersion = Files.readAllBytes(path.toPath());
    otherVersion[3] = '1';
    Files.write(path.toPath(), otherVersion);
    reject(() -> files.read(key, 100));
    // A valid magic prefix alone must never cause a large allocation or a partial hit.
    for (int count : new int[]{0, -1, 2, 65537, Integer.MAX_VALUE}) {
      Files.write(path.toPath(), ByteBuffer.allocate(10).putInt(0x524e5732).putInt(count)
          .put((byte) 'x').put((byte) 'y').array());
      reject(() -> files.read(key, 100));
    }
    // A one-byte invalid UTF-8 manifest with a valid body.
    Files.write(path.toPath(), new byte[]{82, 78, 87, 50, 0, 0, 0, 1, -1, 120});
    reject(() -> files.read(key, 100));
    Files.write(path.toPath(), new byte[]{1, 2, 3});
    reject(() -> files.read(key, 100));
    files.write(key, metadata, html);
    File scratch = File.createTempFile("rnwa-", ".tmp", root);
    Files.write(scratch.toPath(), new byte[]{1, 2});
    assert scratch.setLastModified(1000);
    assert Arrays.equals(files.read(key, 100).body, html);
    assert files.updateMetadata(key, metadata, "evict");
    files.write("two", metadata, html);
    assert !scratch.exists();
    assert path.setLastModified(1000);
    files.write("three", metadata, html);
    assert files.read(key, 100) == null;
    assert !sidecar.exists();
    assert !files.updateMetadata(key, "evict", "resurrect");
    assert root.listFiles().length == 2;
    files.write("large", metadata, new byte[170]);
    assert root.listFiles().length == 1;
    assert files.read("large", 180).body.length == 170;
    files.remove("large");
    assert root.delete();
    assert files.read(key, 100) == null;
    files.write(key, metadata, html);
    assert files.updateMetadata(key, metadata, "from-java");
    System.out.println("Java cache tests passed");
  }
}
