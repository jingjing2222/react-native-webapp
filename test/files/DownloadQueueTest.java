package com.reactnativewebapp;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public final class DownloadQueueTest {
  static final Map<String, String> fields = Map.of("webapp-format", "inline-v1");
  static final DownloadQueue.Result ok = new DownloadQueue.Result(200, Map.of(), new byte[]{1});
  static final Object owner = new Object();

  static final class Server implements DownloadQueue.Transport {
    final List<String> started = new ArrayList<>(), stopped = new ArrayList<>();
    final List<DownloadQueue.Completion> replies = new ArrayList<>();
    final List<String> results = new ArrayList<>();
    final DownloadQueue queue = new DownloadQueue(this);

    public Runnable start(DownloadQueue.Job job, DownloadQueue.Completion callback) {
      started.add(job.url);
      replies.add(callback);
      return () -> stopped.add(job.url);
    }
    void load(String url, boolean background) {
      load(url, "default", fields, background);
    }
    void load(String url, String name, Map<String, String> headers, boolean background) {
      queue.load(owner, url, url, name, headers, 10000, DownloadQueue.LIMIT, background, true,
        (result, error, hit, time) -> results.add(url + (error != null ? ":error" :
          !hit ? ":miss" : time > 0 ? ":ready" : ":joined")));
    }
    void complete(int index) { replies.get(index).finish(ok, null); }
    boolean preload(String url) { return queue.preload(url, "default", fields); }
  }

  public static void main(String[] args) {
    Server s = new Server();
    assert s.preload("a") && s.preload("a");
    s.load("b", true);
    s.load("c", true);
    s.load("d", true);
    assert s.started.equals(List.of("a", "b"));
    s.queue.promote(owner, "d");
    s.queue.cancel(owner, "d");
    assert s.started.equals(List.of("a", "b", "d"));
    assert s.stopped.isEmpty();
    s.load("visible", false);
    s.complete(0);
    assert s.started.equals(List.of("a", "b", "d", "visible"));
    s.load("a", false);
    assert s.results.equals(List.of("a:ready"));
    s.queue.cancel(owner, "c");
    assert s.results.get(1).equals("c:error");
    s.complete(3);
    s.load("a", false);
    assert s.started.size() == 5;
    s.complete(4);
    assert s.results.contains("a:miss");
    s.queue.cancel(owner, "b");
    s.complete(1); // A racing completion cannot resurrect or settle a cancelled job twice.
    assert s.stopped.equals(List.of("b"));
    assert s.results.equals(List.of("a:ready", "c:error", "visible:miss", "a:miss", "b:error"));

    s = new Server();
    assert s.preload("a") && s.preload("b") && s.preload("c");
    s.load("a", false);
    assert s.queue.discard("a","default",fields,false);
    assert s.started.equals(List.of("a", "b", "c"));
    s.complete(0);
    assert s.results.equals(List.of("a:joined"));
    assert s.queue.discard("b","default",fields,false);
    assert !s.queue.discard("b","default",fields,false);
    assert s.stopped.equals(List.of("b"));
    s.complete(1);
    s.replies.get(2).finish(null,new IOException());
    s.load("b",false);
    s.load("c",false);
    assert s.started.equals(List.of("a","b","c","b","c"));

    s = new Server();
    assert s.preload("a?one");
    s.complete(0);
    s.load("a?two",false);
    s.load("a?one","other",fields,false);
    s.load("a?one","default",Map.of("x-variant","two"),false);
    assert s.started.size() == 4;
    assert s.results.isEmpty();
    s.load("a?one",false);
    assert s.results.equals(List.of("a?one:ready"));

    s = new Server();
    for (int i=0;i<8;i++) assert s.preload("item"+i);
    assert !s.preload("full");
    assert s.preload("item7");
    assert s.started.size() == 2;
    for (int i=0;i<8;i++) s.complete(i);
    assert !s.queue.discard("item5","default",fields,false);
    assert s.queue.discard("item6","default",fields,false);
    assert s.queue.discard("item7","default",fields,false);

    for (String policy : List.of("private", "no-store", "PUBLIC, No-Cache", "private=\"field\"")) {
      s = new Server();
      assert s.preload("a");
      s.replies.get(0).finish(new DownloadQueue.Result(200,Map.of("cache-control",policy),ok.body),null);
      s.load("a",false);
      assert s.started.equals(List.of("a","a"));
    }
    DownloadQueue.Result inline = new DownloadQueue.Result(200, fields, ok.body);
    Server cached = new Server();
    long storedAt = System.currentTimeMillis() - 1000;
    assert cached.queue.reconcile("cached", "default", fields, storedAt, inline, storedAt + 60000) == 0;
    assert cached.preload("cached");
    assert cached.queue.reconcile("cached", "default", fields, storedAt - 1, null, 0) == 2;
    cached.load("cached", false);
    assert cached.started.isEmpty() && cached.results.equals(List.of("cached:ready"));
    assert cached.preload("new");
    assert cached.queue.reconcile("new", "default", fields, storedAt, inline, storedAt + 60000) == 1;
    assert cached.queue.reconcile("expired", "default", fields, storedAt, inline, storedAt + 1) == 0;
    assert cached.preload("expired");
    assert cached.started.equals(List.of("new", "expired"));
    for (boolean nativeFirst : List.of(true, false)) {
      Server shared = new Server();
      if (nativeFirst) assert shared.preload("same");
      shared.load("same", true);
      if (!nativeFirst) assert shared.preload("same");
      Object other = new Object();
      shared.queue.load(other, "other", "same", "default", fields, 10000, 512, true, true,
          (result, error, hit, time) -> {
            assert result == inline && hit && time == 0;
            shared.results.add("other:joined");
          });
      shared.queue.promote(other, "other");
      shared.queue.cancel(owner, "same");
      assert shared.queue.discard("same", "default", fields, false);
      assert shared.stopped.isEmpty();
      shared.replies.get(0).finish(inline, null);
      assert shared.preload("same");
      shared.load("same", true);
      shared.load("same", false);
      assert shared.started.equals(List.of("same"));
      assert shared.results.equals(List.of("same:error", "other:joined", "same:ready", "same:ready"));
      assert shared.queue.discard("same", "default", fields, true);
      shared.load("same", false);
      assert shared.started.equals(List.of("same", "same"));
    }
    System.out.println("Android preload queue passed");
  }
}
