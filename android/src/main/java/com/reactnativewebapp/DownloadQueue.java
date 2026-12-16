package com.reactnativewebapp;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** One process-wide transfer per public representation. A subscriber never owns the underlying GET. */
final class DownloadQueue {
  static final int LIMIT = 4 * 1024 * 1024;
  static final int TIMEOUT = 10_000;
  private static final int TTL = 15_000;
  private static final Pattern PRIVATE = Pattern.compile(
      "(?:^|,)\\s*(?:private|no-store|no-cache)(?:\\s*[,=]|$)", Pattern.CASE_INSENSITIVE);

  interface Callback {
    void complete(Result result, Exception error, boolean preloaded, long receivedAt);
  }

  interface Completion {
    void finish(Result result, Exception error);
  }

  interface Transport {
    // Return a cancellation hook immediately. Completion is asynchronous.
    Runnable start(Job job, Completion completion);
  }

  static final class Result {
    final int status;
    final Map<String, String> headers;
    final byte[] body;

    Result(int status, Map<String, String> headers, byte[] body) {
      this.status = status;
      this.headers = headers;
      this.body = body;
    }

    boolean canHold() {
      return status == 200 && body != null && body.length <= LIMIT
          && !PRIVATE.matcher(headers.getOrDefault("cache-control", "")).find();
    }
  }

  private static final class Subscriber {
    final Object owner;
    final String token;
    final Callback callback;
    final int timeout;
    boolean background;
    ScheduledFuture<?> deadline;

    Subscriber(Object owner, String token, Callback callback, int timeout, boolean background) {
      this.owner = owner;
      this.token = token;
      this.callback = callback;
      this.timeout = timeout;
      this.background = background;
    }

    void finish(Result result, Exception error, boolean preloaded) {
      if (deadline != null) deadline.cancel(false);
      callback.complete(result, error, preloaded, 0);
    }
  }

  static final class Job {
    final String url;
    final String namespace;
    final Map<String, String> headers;
    final int timeout;
    final int limit;
    final List<Subscriber> subscribers = new ArrayList<>();
    boolean share;
    boolean nativeInterest;
    boolean preloaded;
    Runnable stop;
    Result ready;
    long receivedAt;
    long expiresAt;

    Job(String url, String namespace, Map<String, String> headers, int timeout, int limit, boolean share) {
      this.url = url;
      this.namespace = namespace;
      this.headers = headers;
      this.timeout = timeout;
      this.limit = limit;
      this.share = share;
    }

    boolean matches(String url, String namespace, Map<String, String> headers) {
      return share && this.url.equals(url) && this.namespace.equals(namespace) && this.headers.equals(headers);
    }

    boolean background() {
      for (Subscriber s : subscribers) if (!s.background) return false;
      return true;
    }
  }

  private final List<Job> jobs = new ArrayList<>();
  private final Transport transport;
  private final ScheduledThreadPoolExecutor timer = new ScheduledThreadPoolExecutor(1, runnable -> {
    Thread thread = new Thread(runnable, "WebApp expiry");
    thread.setDaemon(true);
    return thread;
  });

  DownloadQueue(Transport transport) {
    this.transport = transport;
    timer.setRemoveOnCancelPolicy(true);
    timer.setKeepAliveTime(30, TimeUnit.SECONDS);
    timer.allowCoreThreadTimeOut(true);
  }

  private synchronized void expire() {
    long now = System.currentTimeMillis();
    jobs.removeIf(job -> job.ready != null && (job.receivedAt > now || now >= job.expiresAt));
  }

  private Job find(String url, String namespace, Map<String, String> headers) {
    expire();
    for (Job job : jobs) if (job.matches(url, namespace, headers)) return job;
    return null;
  }

  synchronized int reconcile(String url, String namespace, Map<String, String> headers, long storedAt,
      Result offered, long expiresAt) {
    Job current = find(url, namespace, headers);
    if (current != null) {
      if (current.ready == null) return current.preloaded ? 1 : 0;
      if (current.receivedAt > storedAt) return 2;
      if (current.receivedAt == storedAt) return 0;
    }
    if (offered != null && offered.canHold() && expiresAt > System.currentTimeMillis()) {
      if (current != null) jobs.remove(current);
      Job cached = new Job(url, namespace, headers, TIMEOUT, LIMIT, true);
      cached.preloaded = true;
      retain(cached, offered, storedAt, expiresAt);
    }
    return 0;
  }

  synchronized boolean preload(String url, String namespace, Map<String, String> headers) {
    Job job = find(url, namespace, headers);
    if (job == null) {
      int pending = 0;
      for (Job item : jobs) if (item.nativeInterest) pending++;
      if (pending >= 8) return false;
      job = new Job(url, namespace, headers, TIMEOUT, LIMIT, true);
      jobs.add(job);
    }
    job.nativeInterest = true;
    job.preloaded = true;
    drain();
    return true;
  }

  synchronized void load(Object owner, String token, String url, String namespace, Map<String, String> headers,
      int timeout, int limit, boolean background, boolean acceptPreload, Callback callback) {
    Job job = find(url, namespace, headers);
    if (!acceptPreload && job != null) {
      // An expired handoff is retried unconditionally. Never join a refresh
      // to the earlier response, even when it had no ETag.
      if (job.ready != null) jobs.remove(job);
      job = null;
    }
    if (job != null && job.ready != null) {
      // A plain web document has exactly one handoff.
      if (!job.ready.headers.containsKey("webapp-format")) jobs.remove(job);
      callback.complete(job.ready, null, true, job.receivedAt);
      return;
    }
    if (job == null) {
      job = new Job(url, namespace, headers, timeout, limit, acceptPreload);
      jobs.add(job);
    }
    job.preloaded |= background && acceptPreload;
    Subscriber s = new Subscriber(owner, token, callback, timeout, background);
    job.subscribers.add(s);
    if (job.stop != null) deadline(job, s);
    drain();
  }

  private void deadline(Job job, Subscriber s) {
    if (s.timeout >= job.timeout) return;
    s.deadline = timer.schedule(() -> {
      synchronized (DownloadQueue.this) {
        if (!job.subscribers.remove(s)) return;
        stopIfUnused(job);
        s.finish(null, new IOException("Document request timed out"), false);
        drain();
      }
    }, s.timeout, TimeUnit.MILLISECONDS);
  }

  private void drain() {
    int active = 0, background = 0;
    for (Job job : jobs) {
      if (job.stop != null) {
        active++;
        if (job.background()) background++;
      }
    }
    // Preserve a transfer slot for a screen. Promotion changes the existing
    // job's priority without restarting it or losing its other subscribers.
    for (int pass = 0; pass < 2; pass++) {
      for (Job job : jobs) {
        if (active >= 3) return;
        if (job.stop != null || job.ready != null || job.background() != (pass == 1)) continue;
        if (pass == 1 && background >= 2) return;
        if (pass == 1) background++;
        active++;
        for (Subscriber s : job.subscribers) deadline(job, s);
        job.stop = transport.start(job, (result, error) -> finish(job, result, error));
      }
    }
  }

  private synchronized void finish(Job job, Result result, Exception error) {
    if (!jobs.remove(job)) return;
    job.stop = null;
    List<Subscriber> listeners = new ArrayList<>(job.subscribers);
    job.subscribers.clear(); // Ready responses must not retain a React runtime.
    if (job.share && job.preloaded && error == null && result != null && result.canHold()
        && (listeners.isEmpty() || result.headers.containsKey("webapp-format"))) {
      retain(job, result, System.currentTimeMillis(), Long.MAX_VALUE);
    }
    drain();
    for (Subscriber s : listeners) s.finish(result, error, job.preloaded);
  }

  private void retain(Job job, Result result, long receivedAt, long expiresAt) {
    Job oldest = null;
    int ready = 0;
    for (Job item : jobs) {
      if (item.ready == null) continue;
      if (oldest == null) oldest = item;
      ready++;
    }
    if (ready >= 2) jobs.remove(oldest);
    job.ready = result;
    job.receivedAt = receivedAt;
    job.expiresAt = Math.min(expiresAt, System.currentTimeMillis() + TTL);
    jobs.add(job);
    timer.schedule(this::expire, TTL, TimeUnit.MILLISECONDS);
  }

  synchronized void promote(Object owner, String token) {
    for (Job job : jobs) {
      for (Subscriber s : job.subscribers) {
        if (s.owner == owner && token.equals(s.token)) {
          s.background = false;
          drain();
          return;
        }
      }
    }
  }

  private void stopIfUnused(Job job) {
    if (job.nativeInterest || !job.subscribers.isEmpty()) return;
    jobs.remove(job);
    if (job.stop != null) job.stop.run();
  }

  synchronized void cancel(Object owner, String token) {
    for (Job job : new ArrayList<>(jobs)) {
      for (Subscriber s : new ArrayList<>(job.subscribers)) {
        if (s.owner != owner || (token != null && (!s.background || !token.equals(s.token)))) continue;
        job.subscribers.remove(s);
        stopIfUnused(job);
        s.finish(null, new IOException("Download cancelled"), false);
      }
    }
    drain();
  }

  synchronized boolean discard(String url, String namespace, Map<String, String> headers, boolean invalidate) {
    Job job = find(url, namespace, headers);
    if (job == null || (!invalidate && !job.nativeInterest)) return false;
    job.nativeInterest = false;
    if (invalidate) job.share = false;
    stopIfUnused(job);
    drain();
    return true;
  }
}
