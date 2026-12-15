package com.reactnativewebapp;

import java.io.File;
import java.io.IOException;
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
      System.out.println("Java read the Apple record");
      return;
    }
    assert files.read(key, 100) == null;
    files.remove(key);
    files.write(key, metadata, html);
    File path = root.listFiles()[0];
    assert path.getName().matches("[a-f0-9]{64}\\.rnwa");
    assert files.read(key, html.length).metadata.equals(metadata);
    assert Arrays.equals(files.read(key, html.length).body, html);
    reject(() -> files.read(key, html.length - 1));
    reject(() -> files.write(key, metadata, new byte[201]));
    assert Arrays.equals(files.read(key, html.length).body, html);
    files.write(key, "updated", html);
    assert root.listFiles().length == 1;
    assert files.read(key, 100).metadata.equals("updated");
    Files.write(path.toPath(), new byte[]{1,2,3});
    reject(() -> files.read(key, 100));
    files.write(key, metadata, html);
    files.write("two", metadata, html);
    assert path.setLastModified(1000);
    files.write("three", metadata, html);
    assert files.read(key, 100) == null;
    assert root.listFiles().length == 2;
    files.write("large", metadata, new byte[170]);
    assert root.listFiles().length == 1;
    assert files.read("large", 180).body.length == 170;
    files.remove("large");
    assert root.delete();
    assert files.read(key, 100) == null;
    files.write(key, metadata, html);
    System.out.println("Java cache tests passed");
  }
}
