#import "RNWAWebViewPrewarmer+Internal.h"
#import <assert.h>

int main(void) {
  @autoreleasepool {
    Class warm = RNWAWebViewPrewarmer.class;
    NSObject *a = [NSObject new], *b = [NSObject new];
    assert(![warm prewarmSlot:@""]);
    assert(![warm prewarmSlot:@"bad name"]);
    assert(![warm prewarmSlot:[@"x" stringByPaddingToLength:129 withString:@"a" startingAtIndex:0]]);
    assert([warm prewarmSlot:@"boot"]);
    assert([warm claim:@"boot" owner:a token:@"1"]);
    assert([warm prewarmSlot:@"boot"]);
    assert([warm claim:@"boot" owner:a token:@"1"]);
    assert(![warm claim:@"boot" owner:a token:@"2"]);
    assert(![warm claim:@"boot" owner:b token:@"1"]);
    assert(![warm releaseOwner:b token:@"1"]);
    assert(![warm releaseOwner:a token:@"2"]);
    assert([warm releaseOwner:a token:@"1"]);
    assert([warm claim:@"boot" owner:b token:@"1"]);
    assert([warm prewarmSlot:@"orders.en-1_2"]);
    assert(![warm releaseOwner:b token:@"1"]);
    assert(![warm claim:@"boot" owner:a token:@"1"]);
    assert(![warm cancelSlot:@"boot"]);
    [warm expireAt:NSProcessInfo.processInfo.systemUptime];
    assert([warm claim:@"orders.en-1_2" owner:a token:@"2"]);
    assert([warm releaseOwner:a token:nil]);
    assert([warm claim:@"orders.en-1_2" owner:b token:@"1"]);
    [warm expireAt:NSProcessInfo.processInfo.systemUptime + 16];
    assert(![warm claim:@"orders.en-1_2" owner:b token:@"1"]);
    assert(![warm cancelSlot:@"orders.en-1_2"]);
    assert([warm prewarmSlot:@"cart"]);
    assert([warm cancelSlot:@"cart"]);
    assert(![warm claim:@"cart" owner:a token:@"1"]);
    assert([warm prewarmSlot:@"cart"]);
    [warm clear];
    assert(![warm claim:@"cart" owner:a token:@"1"]);
    puts("Apple WebView slot passed");
  }
  return 0;
}
