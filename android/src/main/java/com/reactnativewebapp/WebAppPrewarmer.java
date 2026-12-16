package com.reactnativewebapp;

import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewOutcomeReceiver;
import androidx.webkit.WebViewStartUpConfig;
import androidx.webkit.WebViewStartUpResult;
import androidx.webkit.WebViewStartupException;
import java.util.concurrent.Executors;

/** Prepares WebView startup and requests one empty host from app.slot(name, false). */
public final class WebAppPrewarmer {
  static final WarmupSlot SLOT = new WarmupSlot();
  private static final Handler MAIN = new Handler(Looper.getMainLooper());
  private static final Runnable EXPIRE = () -> SLOT.expire(SystemClock.elapsedRealtime());
  // Accessed only by the main looper. Never retain an Activity or React context.
  private static boolean registered;
  private static boolean started;

  private WebAppPrewarmer() {}

  /** Returns immediately. A later request replaces the previous reservation. */
  public static boolean prewarm(Context context, String name) {
    if (!WarmupSlot.valid(name) || context == null) return false;
    Context application = context.getApplicationContext();
    if (application == null) return false;
    SLOT.request(name, SystemClock.elapsedRealtime());
    MAIN.post(() -> {
      MAIN.removeCallbacks(EXPIRE);
      MAIN.postDelayed(EXPIRE, WarmupSlot.TTL_MS);
      if (!registered) {
        registered = true;
        application.registerComponentCallbacks(new ComponentCallbacks2() {
          @Override public void onConfigurationChanged(Configuration configuration) {}
          @Override public void onLowMemory() { SLOT.cancel(null); }
          @Override public void onTrimMemory(int level) {
            if (level >= TRIM_MEMORY_RUNNING_LOW) SLOT.cancel(null);
          }
        });
      }
      if (started) return;
      started = true;
      try {
        WebViewStartUpConfig config = new WebViewStartUpConfig.Builder(
            Executors.newCachedThreadPool()).build();
        WebViewCompat.startUpWebView(application, config,
            new WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException>() {
              @Override public void onResult(WebViewStartUpResult result) {
                SLOT.engineReady();
              }
              @Override public void onError(WebViewStartupException error) {
                failed();
              }
            });
      } catch (RuntimeException | LinkageError unavailable) {
        failed();
      }
    });
    return true;
  }

  private static void failed() {
    started = false;
    SLOT.cancel(null);
  }

  /** Cancels a pending blank host. Engine startup is process-wide and can finish. */
  public static boolean cancel(String name) {
    return WarmupSlot.valid(name) && SLOT.cancel(name);
  }
}
