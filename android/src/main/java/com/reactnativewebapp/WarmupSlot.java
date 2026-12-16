package com.reactnativewebapp;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.regex.Pattern;

/** Only the reservation lives here. React owns the actual WebView and its Activity. */
final class WarmupSlot {
  static final long TTL_MS = 15_000;
  private static final Pattern NAME = Pattern.compile("[A-Za-z0-9._-]{1,128}");

  interface Listener {
    void warmupChanged(String name);
  }

  private final Set<Listener> listeners = Collections.newSetFromMap(new WeakHashMap<>());
  private WeakReference<Listener> owner = new WeakReference<>(null);
  private String token;
  private String name;
  private long expires;
  private boolean ready;

  static boolean valid(String name) {
    return name != null && NAME.matcher(name).matches();
  }

  synchronized void request(String key, long now) {
    boolean refresh = key.equals(name) && now < expires;
    expires = now + TTL_MS;
    if (refresh) return;
    owner.clear();
    token = null;
    name = key;
    notifyListeners();
  }

  synchronized void engineReady() {
    ready = true;
    if (name != null) notifyListeners();
  }

  synchronized boolean claim(String key, Listener listener, String id, long now) {
    listeners.add(listener);
    if (!ready || !key.equals(name) || now >= expires) return false;
    Listener current = owner.get();
    if (current != null) return current == listener && id.equals(token);
    owner = new WeakReference<>(listener);
    token = id;
    return true;
  }

  synchronized boolean release(Listener listener, String id) {
    if (owner.get() != listener || (id != null && !id.equals(token))) return false;
    owner.clear();
    token = null;
    notifyListeners();
    return true;
  }

  synchronized void remove(Listener listener) {
    listeners.remove(listener);
    release(listener, null);
  }

  synchronized boolean cancel(String key) {
    if (name == null || (key != null && !name.equals(key))) return false;
    name = null;
    token = null;
    owner.clear();
    notifyListeners();
    return true;
  }

  synchronized void expire(long now) {
    if (now >= expires) cancel(null);
  }

  private void notifyListeners() {
    for (Listener listener : new ArrayList<>(listeners)) {
      listener.warmupChanged(ready && name != null ? name : "");
    }
  }
}
