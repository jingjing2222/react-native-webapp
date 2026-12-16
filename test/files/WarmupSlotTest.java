package com.reactnativewebapp;

public final class WarmupSlotTest {
  static class Observer implements WarmupSlot.Listener {
    String last;
    public void warmupChanged(String name) { last = name; }
  }

  public static void main(String[] args) {
    assert !WarmupSlot.valid(null);
    assert !WarmupSlot.valid("");
    assert !WarmupSlot.valid("bad name");
    assert !WarmupSlot.valid(new String(new char[129]).replace('\0', 'a'));
    assert WarmupSlot.valid("orders.en-1_2");
    WarmupSlot slot = new WarmupSlot();
    Observer a = new Observer(), b = new Observer();
    slot.request("boot", 1);
    assert !slot.claim("boot", a, "1", 2);
    slot.engineReady();
    assert "boot".equals(a.last);
    assert slot.claim("boot", a, "1", 3);
    assert slot.claim("boot", a, "1", 4);
    assert !slot.claim("boot", a, "2", 4);
    assert !slot.claim("boot", b, "1", 4);
    assert !slot.release(b, "1");
    assert !slot.release(a, "2");
    slot.request("boot", 900);
    slot.expire(1 + WarmupSlot.TTL_MS);
    assert !slot.claim("boot", b, "1", 2 + WarmupSlot.TTL_MS);
    assert slot.release(a, "1");
    assert slot.claim("boot", b, "1", 3 + WarmupSlot.TTL_MS);
    slot.request("orders", 16000);
    assert "orders".equals(b.last);
    assert !slot.release(b, "1");
    assert !slot.claim("boot", a, "1", 16001);
    assert !slot.cancel("boot");
    assert slot.claim("orders", a, "2", 16001);
    slot.remove(a);
    assert slot.claim("orders", b, "1", 16002);
    assert !slot.claim("orders", b, "1", 16000 + WarmupSlot.TTL_MS);
    slot.expire(16000 + WarmupSlot.TTL_MS);
    assert "".equals(b.last);
    assert !slot.cancel("orders");
    slot.request("cart", 35000);
    assert slot.cancel("cart");
    assert !slot.claim("cart", a, "3", 35001);
    slot.request("cart", 35002);
    assert slot.cancel(null);
    assert !slot.claim("cart", a, "3", 35003);
    System.out.println("Android WebView slot passed");
  }
}
