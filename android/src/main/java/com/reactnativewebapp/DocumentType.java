package com.reactnativewebapp;

/** Reject unsupported encodings before reading a response into the UTF-8 store. */
final class DocumentType {
  static boolean accepts(String contentType) {
    String[] parts = contentType.split(";", -1);
    if (!"text/html".equalsIgnoreCase(parts[0].trim())) return false;
    for (int i = 1; i < parts.length; i++) {
      String[] param = parts[i].split("=", 2);
      if (!"charset".equalsIgnoreCase(param[0].trim())) continue;
      String charset = param.length == 2 ? param[1].trim() : "";
      if (!"utf-8".equalsIgnoreCase(charset) && !"\"utf-8\"".equalsIgnoreCase(charset)) return false;
    }
    return true;
  }
}
