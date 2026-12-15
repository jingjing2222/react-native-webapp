package com.reactnativewebapp;

import android.graphics.Bitmap;
import android.net.http.SslError;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.annotation.RequiresApi;
import java.io.ByteArrayInputStream;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/** Installs a one-shot main-document response and restores the host client immediately. */
@RequiresApi(26)
final class DocumentClient extends WebViewClient {
  private final WebViewClient original;
  private final DocumentStore.Document document;
  private final Map<String, String> headers;
  private final AtomicBoolean consumed = new AtomicBoolean(false);

  private DocumentClient(WebViewClient original, DocumentStore.Document document,
      Map<String, String> headers) {
    this.original = original;
    this.document = document;
    this.headers = headers;
  }

  static void display(WebView view, DocumentStore.Document document, String url,
      Map<String, String> headers) {
    WebViewClient original = view.getWebViewClient();
    DocumentClient client = new DocumentClient(original, document, headers);
    view.setWebViewClient(client);
    try {
      view.loadUrl(url);
    } catch (RuntimeException error) {
      client.restore(view);
      throw error;
    }
  }

  private void restore(WebView view) {
    if (view.getWebViewClient() == this) view.setWebViewClient(original);
  }

  @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    String url = request.getUrl().buildUpon().fragment(null).build().toString();
    if (request.isForMainFrame() && "GET".equals(request.getMethod()) &&
        document.url.equals(url) && consumed.compareAndSet(false, true)) {
      view.post(() -> restore(view));
      return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers,
          new ByteArrayInputStream(document.bytes));
    }
    return original.shouldInterceptRequest(view, request);
  }

  // A few callbacks can arrive between loadUrl and the UI-thread restore.
  @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
    original.onPageStarted(view, url, icon);
  }

  @Override public void onPageFinished(WebView view, String url) {
    if (!"about:blank".equals(url)) restore(view);
    original.onPageFinished(view, url);
  }

  @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
    original.doUpdateVisitedHistory(view, url, reload);
  }

  @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    return original.shouldOverrideUrlLoading(view, request);
  }

  @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
    if (request.isForMainFrame()) restore(view);
    original.onReceivedError(view, request, error);
  }

  @Override public void onReceivedHttpError(WebView view, WebResourceRequest request,
      WebResourceResponse response) {
    original.onReceivedHttpError(view, request, response);
  }

  @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
    original.onReceivedSslError(view, handler, error);
  }

  @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
    return original.onRenderProcessGone(view, detail);
  }
}
