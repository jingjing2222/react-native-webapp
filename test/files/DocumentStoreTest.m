#import <Foundation/Foundation.h>
#import "RNWADocumentStore.h"

int main(void)
{
  @autoreleasepool {
    NSString *url = @"https://app.example/orders";
    NSData *small = [@"abc" dataUsingEncoding:NSUTF8StringEncoding];
    RNWADocumentStore *store = [[RNWADocumentStore alloc] initWithMaxBytes:8 maxDocuments:2];
    NSString *first = [store insertBody:small url:url];
    NSString *second = [store insertBody:small url:url];
    NSDictionary *retained = [store document:first];
    assert([retained[@"url"] isEqualToString:url] && [retained[@"body"] isEqual:small]);
    assert(![first isEqualToString:second]);
    NSString *third = [store insertBody:small url:url];
    assert(![store document:second] && [store document:first] && [store document:third]);
    NSData *full = [NSMutableData dataWithLength:8];
    NSString *fourth = [store insertBody:full url:url];
    assert(![store document:first] && ![store document:third]);
    assert(![store insertBody:[NSMutableData dataWithLength:9] url:url]);
    assert(![store insertBody:NSData.data url:url]);
    assert([[store document:fourth][@"body"] isEqual:full]);
    assert([retained[@"body"] isEqual:small]);

    // Run through multiple full caches. A just-issued token must be usable by
    // both the persistence worker and the WebView when the count or byte cap hits.
    store = [RNWADocumentStore new];
    for (NSUInteger i = 0; i < 1024; i++) {
      @autoreleasepool {
        NSData *data = [NSMutableData dataWithLength:16384 + (i % 8) * 98304];
        NSString *token = [store insertBody:data url:url];
        assert(token && [store document:token][@"body"] == data);
        assert([[store document:token][@"url"] isEqualToString:url]);
      }
    }
    // Concurrent callers whose working set fits must not lose a handle.
    store = [[RNWADocumentStore alloc] initWithMaxBytes:1024 maxDocuments:128];
    dispatch_apply(100, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^(size_t index) {
      NSString *token = [store insertBody:small url:url];
      assert([store document:token][@"body"] == small);
    });
    puts("Apple in-memory document reuse and eviction tests passed");
  }
  return 0;
}
