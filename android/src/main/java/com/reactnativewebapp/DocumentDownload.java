package com.reactnativewebapp;

import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.CookieJar;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.brotli.BrotliInterceptor;

/** No React classes, JS values or application context on the pre-launch path. */
final class DocumentDownload implements DownloadQueue.Transport {
  private static final class Client {
    // Even TLS provider initialization runs off the application thread.
    static final OkHttpClient HTTP = new OkHttpClient.Builder()
        .addInterceptor(BrotliInterceptor.INSTANCE)
        .cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).build();
  }

  private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
      3, 3, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<>());

  DocumentDownload() {
    workers.allowCoreThreadTimeOut(true);
  }

  @Override public Runnable start(DownloadQueue.Job job, DownloadQueue.Completion callback) {
    class Transfer implements Runnable {
      volatile boolean cancelled;
      volatile Call call;
      @Override public void run() {
        if (cancelled) return;
        DownloadQueue.Result result;
        try {
          Request.Builder builder = new Request.Builder().url(job.url);
          for (var field : job.headers.entrySet()) builder.header(field.getKey(), field.getValue());
          Request request = builder.build();
          if (!request.isHttps() || !request.url().username().isEmpty() || !request.url().password().isEmpty()) {
            throw new IOException("Expected a public HTTPS URL");
          }
          call = Client.HTTP.newCall(request);
          call.timeout().timeout(job.timeout, TimeUnit.MILLISECONDS);
          if (cancelled) return;
          try (Response response = call.execute()) {
            result = read(response, job.limit);
          }
        } catch (Exception error) {
          callback.finish(null, error);
          return;
        }
        callback.finish(result, null);
      }
    }
    Transfer transfer = new Transfer();
    workers.execute(transfer);
    return () -> {
      transfer.cancelled = true;
      workers.remove(transfer);
      if (transfer.call != null) transfer.call.cancel();
    };
  }

  private static DownloadQueue.Result read(Response response, int limit) throws IOException {
    Map<String, String> fields = new HashMap<>();
    for (String name : response.headers().names()) {
      String key = name.toLowerCase(Locale.ROOT);
      fields.put(key, key.startsWith("set-cookie") ? "" : String.join(", ", response.headers(name)));
    }
    byte[] bytes = null;
    var body = response.body();
    if (response.code() == 200 && !fields.containsKey("set-cookie") && !fields.containsKey("set-cookie2")
        && body != null && DocumentType.accepts(fields.getOrDefault("content-type", ""))) {
      if (body.contentLength() > limit || body.source().request((long) limit + 1)) {
        throw new IOException("Document exceeds maxBytes");
      }
      bytes = body.source().readByteArray();
      if (bytes.length == 0) bytes = null;
    }
    return new DownloadQueue.Result(response.code(), fields, bytes);
  }
}
