#import "RNWAPreloader+Internal.h"
#import "RNWADownload.h"
#import <assert.h>

// Link the real scheduler to a controllable URLSession stand-in.
@interface TestTask : NSObject
@property(nonatomic) float priority;
@property(nonatomic, copy) RNWACompletion completion;
@property(nonatomic, strong) NSURLRequest *request;
@property(nonatomic) BOOL cancelled;
@end

static NSMutableDictionary<NSString *, TestTask *> *running;
static dispatch_semaphore_t resumed;
static int count;

@implementation TestTask
- (void)resume
{
  @synchronized (running) {
    running[self.request.URL.absoluteString] = self;
    count++;
  }
  dispatch_semaphore_signal(resumed);
}
- (void)cancel { self.cancelled = YES; }
- (void)finish
{
  self.completion(200, @{@"content-type":@"text/html"}, [@"hello" dataUsingEncoding:NSUTF8StringEncoding], nil);
}
@end

@implementation RNWADownload
+ (BOOL)acceptsContentType:(NSString *)contentType { return YES; }
+ (NSURLSessionDataTask *)task:(NSURLRequest *)request limit:(NSUInteger)limit
                      timeout:(NSTimeInterval)timeout completion:(RNWACompletion)completion
{
  TestTask *task = [TestTask new];
  task.completion = completion;
  task.request = request;
  return (NSURLSessionDataTask *)task;
}
@end

static void waitForTask(void)
{
  assert(dispatch_semaphore_wait(resumed, dispatch_time(DISPATCH_TIME_NOW, 3*NSEC_PER_SEC)) == 0);
}

static void load(NSString *url, BOOL background, RNWAReply reply)
{
  [RNWAPreloader loadURL:url namespace:@"default" headers:@{@"webapp-format":@"inline-v1"}
                   owner:running token:url timeoutMs:10000 limit:4194304 background:background
           acceptPreload:YES completion:reply];
}

int main(void)
{
  @autoreleasepool {
    running = [NSMutableDictionary new];
    resumed = dispatch_semaphore_create(0);
    NSString *a = @"https://shop.example/a?q=1";
    NSString *b = @"https://shop.example/b";
    NSString *c = @"https://shop.example/c";
    NSString *d = @"https://shop.example/d";
    assert(![RNWAPreloader preloadURL:@"http://shop.example"]);
    assert(![RNWAPreloader preloadURL:@"https://user@shop.example"]);
    for (NSString *name in @[@"Authorization", @"Sec-Test", @"Cookie", @"If-Match", @"Bad Name"]) {
      assert(![RNWAPreloader preloadURL:a namespace:@"default" headers:@{name:@"v"}]);
    }
    assert(![RNWAPreloader preloadURL:a namespace:@"default" headers:@{@"X-Test":@"v\nbad"}]);
    assert([RNWAPreloader preloadURL:@"HTTPS://SHOP.EXAMPLE:443/a?q=1#before"]);
    assert([RNWAPreloader preloadURL:a]);
    assert([RNWAPreloader preloadURL:b]);
    waitForTask();
    waitForTask();
    assert(count == 2 && running[a] && running[b]);
    assert([[running[a].request valueForHTTPHeaderField:@"WebApp-Format"] isEqualToString:@"inline-v1"]);
    assert(![RNWAPreloader cancelURL:@"https://shop.example/a?q=2"]);
    assert(![RNWAPreloader cancelURL:a namespace:@"beta" headers:@{}]);
    assert(![RNWAPreloader cancelURL:a namespace:@"default" headers:@{@"X-Channel":@"beta"}]);

    __block int hits = 0, errors = 0;
    RNWAReply reply = ^(NSInteger status, NSDictionary *headers, NSData *data, NSError *error, BOOL hit, int64_t time) {
      if (error) { errors++; return; }
      assert(status == 200 && data.length == 5);
      if (hit) hits++;
    };
    load(c, YES, reply);
    load(d, YES, reply);
    [RNWAPreloader promote:d owner:running];
    waitForTask();
    assert(count == 3 && !running[c] && running[d].priority == NSURLSessionTaskPriorityHigh);
    [RNWAPreloader cancel:d owner:running];
    assert(!running[d].cancelled);
    [RNWAPreloader cancel:c owner:running];
    assert(errors == 1);
    load(a, NO, reply);
    assert([RNWAPreloader cancelURL:a]);
    assert(!running[a].cancelled);
    assert(running[a].priority == NSURLSessionTaskPriorityHigh);
    [running[a] finish];
    assert(hits == 1);
    [running[b] finish];
    load(b, NO, ^(NSInteger status, NSDictionary *headers, NSData *data, NSError *error, BOOL hit, int64_t time) {
      assert(hit && time > 0 && status == 200);
      hits++;
    });
    assert(hits == 2 && count == 3);
    [running[d] finish];
    load(b, YES, reply);
    waitForTask();
    assert(count == 4 && running[b].priority == NSURLSessionTaskPriorityLow);
    [RNWAPreloader cancel:b owner:running];
    assert(running[b].cancelled && errors == 2);
    [running[b] finish];
    assert(![RNWAPreloader cancelURL:b]);

    assert([RNWAPreloader preloadURL:a namespace:@"beta" headers:@{@"X-Flavor":@" red "}]);
    waitForTask();
    assert([RNWAPreloader cancelURL:a namespace:@"beta" headers:@{@"x-flavor":@"red"}]);
    assert(running[a].cancelled);
    assert([RNWAPreloader preloadURL:c]);
    waitForTask();
    running[c].completion(200, @{@"cache-control":@"public, No-Store"}, [NSMutableData dataWithLength:1], nil);
    assert(![RNWAPreloader cancelURL:c]);
    for (int i = 0; i < 2; i++) {
      int before = count, previousHits = hits, previousErrors = errors;
      if (!i) assert([RNWAPreloader preloadURL:a]);
      load(a, YES, reply);
      if (i) assert([RNWAPreloader preloadURL:a]);
      waitForTask();
      [RNWAPreloader loadURL:a namespace:@"default" headers:@{@"webapp-format":@"inline-v1"}
                       owner:resumed token:@"other" timeoutMs:10000 limit:512 background:YES
               acceptPreload:YES completion:reply];
      [RNWAPreloader promote:@"other" owner:resumed];
      [RNWAPreloader cancel:a owner:running];
      assert([RNWAPreloader cancelURL:a]);
      assert(!running[a].cancelled && running[a].priority == NSURLSessionTaskPriorityHigh);
      running[a].completion(200, @{@"webapp-format":@"inline-v1"}, [NSMutableData dataWithLength:5], nil);
      assert([RNWAPreloader preloadURL:a]);
      load(a, YES, reply);
      load(a, NO, reply);
      assert(count == before + 1 && hits == previousHits + 3 && errors == previousErrors + 1);
      assert([RNWAPreloader discard:a namespace:@"default" headers:@{@"webapp-format":@"inline-v1"}]);
    }
    int before = count;
    int64_t stored = (int64_t)(NSDate.date.timeIntervalSince1970 * 1000) - 1000;
    NSDictionary *marker = @{@"webapp-format":@"inline-v1"};
    assert([RNWAPreloader reconcile:c namespace:@"default" headers:marker storedAt:stored
                              body:[NSMutableData dataWithLength:5] fields:marker expiresAt:stored+60000] == 0);
    assert([RNWAPreloader preloadURL:c]);
    assert([RNWAPreloader reconcile:c namespace:@"default" headers:marker storedAt:stored-1
                              body:nil fields:nil expiresAt:0] == 2);
    load(c, NO, ^(NSInteger status, NSDictionary *headers, NSData *data, NSError *error, BOOL hit, int64_t time) {
      assert(hit && time == stored && status == 200);
    });
    assert(count == before);
    puts("Apple preload queue passed");
  }
  return 0;
}
