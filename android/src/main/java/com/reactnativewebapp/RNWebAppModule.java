package com.reactnativewebapp;

import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Choreographer;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.module.annotations.ReactModule;
import com.facebook.react.uimanager.UIManagerHelper;
import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@ReactModule(name = RNWebAppModule.NAME)
public final class RNWebAppModule extends NativeWebAppSpec implements WarmupSlot.Listener {
  private final DocumentFiles files;
  private final ExecutorService fileWorker = Executors.newSingleThreadExecutor();
  private final DocumentStore documents = new DocumentStore();
  private final ExecutorService worker = Executors.newFixedThreadPool(3);
  private final ExecutorService verificationWorker = Executors.newSingleThreadExecutor();
  private final DownloadQueue downloads = WebAppPreloader.QUEUE;

  RNWebAppModule(ReactApplicationContext context) {
    super(context);
    files = new DocumentFiles(context.getCacheDir());
  }

  @Override public void invalidate() {
    WebAppPrewarmer.SLOT.remove(this);
    downloads.cancel(this, null);
    fileWorker.shutdown();
    worker.shutdownNow();
    verificationWorker.shutdownNow();
    documents.clear();
    super.invalidate();
  }

  @Override public boolean prewarmView(String slot) {
    return WebAppPrewarmer.prewarm(getReactApplicationContext(), slot);
  }

  @Override public boolean cancelViewWarmup(String slot) {
    return WebAppPrewarmer.cancel(slot);
  }

  @Override public boolean claimViewWarmup(String slot, String token) {
    return WebAppPrewarmer.SLOT.claim(slot, this, token, SystemClock.elapsedRealtime());
  }

  @Override public boolean releaseViewWarmup(String token) {
    return WebAppPrewarmer.SLOT.release(this, token);
  }

  @Override public void warmupChanged(String name) {
    emitOnWarmupChanged(name);
  }

  private interface Task { Object run() throws Exception; }

  private void background(Promise promise, Task task) {
    schedule(worker, promise, task);
  }

  private static void schedule(ExecutorService executor, Promise promise, Task task) {
    executor.execute(() -> {
      try { promise.resolve(task.run()); }
      catch (Exception error) { promise.reject("RNWA_DOCUMENT", error); }
    });
  }

  private static Map<String, String> headerMap(String json) throws Exception {
    JSONObject fields = new JSONObject(json);
    Map<String, String> headers = new HashMap<>();
    for (var names = fields.keys(); names.hasNext();) {
      String key = names.next();
      headers.put(key, fields.getString(key));
    }
    return headers;
  }

  @Override public void download(String url, String headers, double timeoutMs, double maxBytes,
      Promise promise) {
    startDownload(url, headers, timeoutMs, maxBytes, "default", "", false, false, promise);
  }

  @Override public void startDownload(String url, String headers, double timeoutMs, double maxBytes,
      String namespace, String token, boolean background, boolean acceptPreload, Promise promise) {
    int limit = Math.min(DocumentStore.MAX_BYTES, (int) maxBytes);
    try {
      downloads.load(this, token, url, namespace, headerMap(headers), (int) timeoutMs, limit, background,
          acceptPreload, (response, error, preloaded, receivedAt) -> {
        if (error != null) {
          promise.reject("RNWA_DOWNLOAD", error);
          return;
        }
        background(promise, () -> {
          WritableMap result = Arguments.createMap();
          result.putInt("status", response.status);
          result.putString("headers", new JSONObject(response.headers).toString());
          result.putBoolean("preloaded", preloaded);
          result.putDouble("receivedAt", receivedAt);
          if (response.body == null) result.putNull("document");
          else result.putMap("document", documents.put(url, response.body, limit));
          return result;
        });
      });
    } catch (Exception error) { promise.reject("RNWA_DOWNLOAD", error); }
  }

  @Override public void promoteDownload(String token) {
    downloads.promote(this, token);
  }

  @Override public void cancelDownload(String token) {
    downloads.cancel(this, token);
  }

  @Override public double reconcilePreload(String url, String headers, String namespace, double storedAt,
      String id, String responseHeaders, double expiresAt) {
    try {
      var document = id.isEmpty() ? null : documents.get(id);
      var offer = document != null && document.url.equals(url)
          ? new DownloadQueue.Result(200, headerMap(responseHeaders), document.bytes) : null;
      return downloads.reconcile(url, namespace, headerMap(headers), (long) storedAt, offer, (long) expiresAt);
    } catch (Exception ignored) {
      return 0; // An optional handoff must never invalidate a usable local entry.
    }
  }

  @Override public void discardPreload(String url, String headers, String namespace, Promise promise) {
    try { promise.resolve(downloads.discard(url, namespace, headerMap(headers), true)); }
    catch (Exception error) { promise.reject("RNWA_DOWNLOAD", error); }
  }

  @Override public void importHTML(String url, String html, double maxBytes, Promise promise) {
    background(promise, () -> documents.put(url, html.getBytes(StandardCharsets.UTF_8), (int) maxBytes));
  }

  @Override public void restoreDocument(String key, String url, double maxBytes, Promise promise) {
    schedule(fileWorker, promise, () -> {
      int limit = Math.min(DocumentStore.MAX_BYTES, (int) maxBytes);
      DocumentFiles.Saved saved = files.read(key, limit);
      if (saved == null) return null;
      WritableMap reply = Arguments.createMap();
      reply.putString("metadata", saved.metadata);
      reply.putMap("document", documents.put(url, saved.body, limit));
      return reply;
    });
  }

  @Override public void persistDocument(String key, String id, String metadata, String expected, Promise promise) {
    var document = documents.get(id);
    schedule(fileWorker, promise, () -> {
      if (document == null) throw new IOException("Document evicted before persistence");
      if (!files.matches(key, expected)) return false;
      files.write(key, metadata, document.bytes);
      return true;
    });
  }

  @Override public void updateMetadata(String key, String expected, String metadata, Promise promise) {
    schedule(fileWorker, promise, () -> files.updateMetadata(key, expected, metadata));
  }

  @Override public void removeDocument(String key, String expected, Promise promise) {
    schedule(fileWorker, promise, () -> {
      if (!files.matches(key, expected)) return false;
      files.remove(key);
      return true;
    });
  }

  @Override public boolean contains(String id) {
    return documents.get(id) != null;
  }

  @Override public void verifySignature(String key, String payload, String signature, Promise promise) {
    schedule(verificationWorker, promise, () -> {
      byte[] bytes = Base64.decode(key, Base64.NO_WRAP);
      if (bytes.length != 65 || bytes[0] != 4) return false;
      var params = AlgorithmParameters.getInstance("EC");
      params.init(new ECGenParameterSpec("secp256r1"));
      var point = new ECPoint(new BigInteger(1, Arrays.copyOfRange(bytes, 1, 33)),
                              new BigInteger(1, Arrays.copyOfRange(bytes, 33, 65)));
      var spec = new ECPublicKeySpec(point, params.getParameterSpec(ECParameterSpec.class));
      Signature verifier = Signature.getInstance("SHA256withECDSA");
      verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(spec));
      verifier.update(payload.getBytes(StandardCharsets.UTF_8));
      return verifier.verify(Base64.decode(signature, Base64.NO_WRAP));
    });
  }

  private static WebView webView(View view) {
    if (view instanceof WebView) return (WebView) view;
    if (view instanceof ViewGroup group) {
      for (int i = 0; i < group.getChildCount(); i++) {
        WebView child = webView(group.getChildAt(i));
        if (child != null) return child;
      }
    }
    return null;
  }

  @Override public void display(double tag, String id, String url, String headers, Promise promise) {
    var document = documents.get(id);
    if (document == null || !document.url.equals(url.split("#", 2)[0])) {
      promise.reject("RNWA_DOCUMENT", "Missing document or mismatched URL");
      return;
    }
    UiThreadUtil.runOnUiThread(() -> displayWhenMounted((int) tag, document, url, headers, 60, promise));
  }

  @Override public void startupFailed(double tag, String url, Promise promise) {
    probe(tag, url, false, promise);
  }

  @Override public void readFCP(double tag, String url, Promise promise) {
    probe(tag, url, true, promise);
  }

  // Only fixed scalar probes on the original page. No message handler or JS interface.
  private void probe(double tag, String url, boolean paint, Promise promise) {
    Object unavailable = paint ? -2.0 : false;
    String script = paint
        ? "(()=>{const p=performance.getEntriesByName('first-contentful-paint','paint')[0];"
            + "return p&&Number.isFinite(p.startTime)?p.startTime:-1})()"
        : "window.__RNWA_BOOT_ERROR__ === true";
    UiThreadUtil.runOnUiThread(() -> {
      try {
        var manager = UIManagerHelper.getUIManagerForReactTag(getReactApplicationContext(), (int) tag);
        WebView view = manager == null ? null : webView(manager.resolveView((int) tag));
        if (view == null || !url.equals(view.getUrl()) || !view.getSettings().getJavaScriptEnabled()) {
          promise.resolve(unavailable);
          return;
        }
        view.evaluateJavascript(script, result -> {
          if (result == null || !url.equals(view.getUrl())) promise.resolve(unavailable);
          else if (!paint) promise.resolve("true".equals(result));
          else {
            try {
              double value = Double.parseDouble(result);
              promise.resolve(Double.isFinite(value) ? value : unavailable);
            } catch (NumberFormatException ignored) {
              promise.resolve(unavailable);
            }
          }
        });
      } catch (RuntimeException ignored) {
        // A view can disappear after the finish event. Only an explicit failure triggers a retry.
        promise.resolve(unavailable);
      }
    });
  }

  private void displayWhenMounted(int tag, DocumentStore.Document document, String url,
      String headers, int attempts, Promise promise) {
    try {
      var context = getReactApplicationContext();
      var manager = UIManagerHelper.getUIManagerForReactTag(context, tag);
      WebView view = manager == null ? null : webView(manager.resolveView(tag));
      // A warm hit may resolve before Fabric commits the ref's mount.
      if (view == null && attempts > 0 && context.hasActiveReactInstance()) {
        Choreographer.getInstance().postFrameCallback(
            ignored -> displayWhenMounted(tag, document, url, headers, attempts - 1, promise));
        return;
      }
      if (view == null) throw new IllegalStateException("Cannot locate the mounted WebView");
      if (Build.VERSION.SDK_INT < 26) throw new IllegalStateException("Android 8 or later required");
      DocumentClient.display(view, document, url, headerMap(headers));
      promise.resolve(null);
    } catch (Exception error) {
      promise.reject("RNWA_DISPLAY", error);
    }
  }
}
