#import "RNWAPreloader+Internal.h"
#import "RNWADownload.h"

static const int64_t TTL = 15000;

static int64_t Now(void) { return (int64_t)(NSDate.date.timeIntervalSince1970 * 1000); }

@interface RNWASubscriber : NSObject
@property(nonatomic, strong) id owner;
@property(nonatomic, copy) NSString *token;
@property(nonatomic, copy) RNWAReply completion;
@property(nonatomic) NSUInteger timeout;
@property(nonatomic) BOOL background;
@end
@implementation RNWASubscriber
@end

@interface RNWAJob : NSObject
@property(nonatomic, copy) NSString *url;
@property(nonatomic, copy) NSString *name;
@property(nonatomic, copy) NSDictionary *headers;
@property(nonatomic) NSUInteger limit;
@property(nonatomic) NSUInteger timeout;
@property(nonatomic, readonly) BOOL background;
@property(nonatomic) BOOL running;
@property(nonatomic) BOOL preloaded;
@property(nonatomic) BOOL nativeInterest;
@property(nonatomic) BOOL share;
@property(nonatomic, strong) NSMutableArray<RNWASubscriber *> *subscribers;
@property(nonatomic, strong) NSURLSessionDataTask *task;
@property(nonatomic, copy) NSDictionary *fields;
@property(nonatomic, strong) NSData *body;
@property(nonatomic) int64_t receivedAt;
@property(nonatomic) int64_t expiresAt;
@end

@implementation RNWAJob
- (instancetype)init
{
  if ((self = [super init])) _subscribers = [NSMutableArray array];
  return self;
}

- (BOOL)background
{
  for (RNWASubscriber *subscriber in _subscribers) if (!subscriber.background) return NO;
  return YES;
}

- (BOOL)matches:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
{
  return _share && [_url isEqualToString:url] && [_name isEqualToString:name] && [_headers isEqualToDictionary:headers];
}
@end

// Only transport state crosses RN startup. All access to Jobs is synchronized.
// Creating the URLSession and processing response bytes never hold that lock.
static NSMutableArray<RNWAJob *> *Jobs;

@implementation RNWAPreloader

+ (void)initialize
{
  if (self == RNWAPreloader.class) Jobs = [NSMutableArray array];
}

+ (void)expire
{
  int64_t now = Now();
  for (RNWAJob *job in Jobs.copy) {
    if (job.body && (now < job.receivedAt || now >= job.expiresAt)) [Jobs removeObject:job];
  }
}

+ (RNWAJob *)find:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
{
  [self expire];
  for (RNWAJob *job in Jobs) if ([job matches:url namespace:name headers:headers]) return job;
  return nil;
}

+ (void)stopIfUnused:(RNWAJob *)job
{
  if (job.nativeInterest || job.subscribers.count) return;
  [Jobs removeObject:job];
  [job.task cancel];
  job.task = nil;
}

+ (void)deadline:(RNWASubscriber *)subscriber job:(RNWAJob *)job
{
  if (subscriber.timeout >= job.timeout) return;
  __weak RNWASubscriber *listener = subscriber;
  __weak RNWAJob *transfer = job;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, subscriber.timeout * NSEC_PER_MSEC),
                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    @synchronized (self) {
      RNWASubscriber *s = listener;
      RNWAJob *item = transfer;
      if (!s || ![item.subscribers containsObject:s]) return;
      [item.subscribers removeObject:s];
      [self stopIfUnused:item];
      s.completion(0, nil, nil, [NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorTimedOut userInfo:nil], NO, 0);
      [self drain];
    }
  });
}

+ (void)keep:(RNWAJob *)job headers:(NSDictionary *)fields body:(NSData *)body
  receivedAt:(int64_t)receivedAt expiresAt:(int64_t)expiresAt
{
  RNWAJob *oldest = nil;
  NSUInteger ready = 0;
  for (RNWAJob *item in Jobs) {
    if (!item.body) continue;
    if (!oldest) oldest = item;
    ready++;
  }
  if (ready >= 2) [Jobs removeObject:oldest];
  job.receivedAt = receivedAt;
  job.expiresAt = MIN(expiresAt, Now() + TTL);
  job.fields = fields;
  job.body = body;
  [Jobs addObject:job];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, TTL * NSEC_PER_MSEC),
                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    @synchronized (self) { [self expire]; }
  });
}

+ (NSInteger)reconcile:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
              storedAt:(int64_t)storedAt body:(NSData *)body fields:(NSDictionary *)fields expiresAt:(int64_t)expiresAt
{
  @synchronized (self) {
    RNWAJob *current = [self find:url namespace:name headers:headers];
    if (current) {
      if (!current.body) return current.preloaded ? 1 : 0;
      if (current.receivedAt > storedAt) return 2;
      if (current.receivedAt == storedAt) return 0;
    }
    if (body.length && body.length <= 4 * 1024 * 1024 && expiresAt > Now()) {
      if (current) [Jobs removeObject:current];
      RNWAJob *cached = [RNWAJob new];
      cached.url = url;
      cached.name = name;
      cached.headers = headers;
      cached.share = YES;
      cached.preloaded = YES;
      [self keep:cached headers:fields body:body receivedAt:storedAt expiresAt:expiresAt];
    }
    return 0;
  }
}

+ (void)finish:(RNWAJob *)job status:(NSInteger)status headers:(NSDictionary *)fields
          data:(NSData *)data error:(NSError *)error
{
  NSArray<RNWASubscriber *> *listeners;
  @synchronized (self) {
    if (![Jobs containsObject:job]) return;
    [Jobs removeObject:job];
    listeners = job.subscribers.copy;
    [job.subscribers removeAllObjects];
    job.task = nil;
    job.running = NO;
    NSString *cc = [fields[@"cache-control"] lowercaseString] ?: @"";
    BOOL restricted = [cc rangeOfString:@"(?:^|,)\\s*(?:private|no-store|no-cache)(?:\\s*[,=]|$)"
                                options:NSRegularExpressionSearch].location != NSNotFound;
    if (job.share && job.preloaded && !error && status == 200 && data.length && data.length <= 4 * 1024 * 1024 &&
        !restricted && (!listeners.count || fields[@"webapp-format"])) {
      [self keep:job headers:fields body:data receivedAt:Now() expiresAt:INT64_MAX];
    }
    [self drain];
  }
  for (RNWASubscriber *s in listeners) s.completion(status, fields, data, error, job.preloaded, 0);
}

+ (void)start:(RNWAJob *)job
{
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:job.url]];
    request.allHTTPHeaderFields = job.headers;
    NSURLSessionDataTask *task = [RNWADownload task:request limit:job.limit timeout:job.timeout / 1000.0
        completion:^(NSInteger status, NSDictionary *headers, NSData *data, NSError *error) {
      [self finish:job status:status headers:headers data:data error:error];
    }];
    @synchronized (self) {
      if (![Jobs containsObject:job]) {
        [task cancel];
        return;
      }
      job.task = task;
      task.priority = job.background ? NSURLSessionTaskPriorityLow : NSURLSessionTaskPriorityHigh;
      [task resume];
    }
  });
}

+ (void)drain
{
  NSUInteger active = 0, background = 0;
  for (RNWAJob *job in Jobs) {
    if (job.running) {
      active++;
      if (job.background) background++;
    }
  }
  for (int pass = 0; pass < 2; pass++) {
    for (RNWAJob *job in Jobs) {
      if (active >= 3) return;
      if (job.running || job.body || job.background != (pass == 1)) continue;
      if (job.background && background >= 2) return;
      if (job.background) background++;
      active++;
      job.running = YES;
      for (RNWASubscriber *s in job.subscribers) [self deadline:s job:job];
      [self start:job];
    }
  }
}

+ (BOOL)submit:(NSString *)raw namespace:(NSString *)name headers:(NSDictionary *)headers cancel:(BOOL)cancel
{
  NSURLComponents *url = [NSURLComponents componentsWithString:raw];
  if (![url.scheme.lowercaseString isEqualToString:@"https"] || !url.host.length || url.user || url.password ||
      (url.port && (url.port.integerValue <= 0 || url.port.integerValue > 65535)) ||
      ![name stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length) return NO;
  url.scheme = @"https";
  url.host = url.host.lowercaseString;
  if (url.port.integerValue == 443) url.port = nil;
  if (!url.path.length) url.path = @"/";
  url.fragment = nil;
  if (!url.URL) return NO;
  NSMutableDictionary *fields = [NSMutableDictionary dictionary];
  for (NSString *header in headers) {
    NSString *value = headers[header];
    if (![header isKindOfClass:NSString.class] || ![value isKindOfClass:NSString.class] || !header.length ||
        [header rangeOfString:@"[^!#$%&'*+.^_|~a-zA-Z0-9-]" options:NSRegularExpressionSearch].location != NSNotFound ||
        [value rangeOfString:@"[^ -~]" options:NSRegularExpressionSearch].location != NSNotFound) return NO;
    NSString *key = header.lowercaseString;
    NSString *forbidden = @"^(?:authorization|proxy-.*|cookie2?|set-cookie|host|connection|content-length|"
                           "content-encoding|transfer-encoding|upgrade|te|trailer|expect|range|if-.*|sec-.*|"
                           "origin|referer|accept-encoding|x-http-method-override|__proto__)$";
    if (fields[key] || [key rangeOfString:forbidden options:NSRegularExpressionSearch].location != NSNotFound) return NO;
    fields[key] = [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
  }
  if (!fields[@"webapp-format"]) fields[@"webapp-format"] = @"inline-v1";
  if (![fields[@"webapp-format"] length]) return NO;
  @synchronized (self) {
    RNWAJob *job = [self find:url.string namespace:name headers:fields];
    if (cancel) {
      if (!job.nativeInterest) return NO;
      job.nativeInterest = NO;
      [self stopIfUnused:job];
      [self drain];
      return YES;
    }
    if (!job) {
      NSUInteger pending = 0;
      for (RNWAJob *item in Jobs) if (item.nativeInterest) pending++;
      if (pending >= 8) return NO;
      job = [RNWAJob new];
      job.url = url.string;
      job.name = name;
      job.headers = fields;
      job.limit = 4 * 1024 * 1024;
      job.timeout = 10000;
      job.share = YES;
      [Jobs addObject:job];
    }
    job.nativeInterest = YES;
    job.preloaded = YES;
    [self drain];
    return YES;
  }
}

+ (BOOL)preloadURL:(NSString *)url
{
  return [self preloadURL:url namespace:@"default" headers:@{}];
}

+ (BOOL)preloadURL:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
{
  return [self submit:url namespace:name headers:headers cancel:NO];
}

+ (BOOL)cancelURL:(NSString *)url
{
  return [self cancelURL:url namespace:@"default" headers:@{}];
}

+ (BOOL)cancelURL:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
{
  return [self submit:url namespace:name headers:headers cancel:YES];
}

+ (void)loadURL:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
          owner:(id)owner token:(NSString *)token timeoutMs:(NSUInteger)timeout limit:(NSUInteger)limit
     background:(BOOL)background acceptPreload:(BOOL)acceptPreload completion:(RNWAReply)completion
{
  @synchronized (self) {
    RNWAJob *job = [self find:url namespace:name headers:headers];
    if (!acceptPreload && job) {
      if (job.body) [Jobs removeObject:job];
      job = nil;
    }
    if (job.body) {
      if (!job.fields[@"webapp-format"]) [Jobs removeObject:job];
      completion(200, job.fields, job.body, nil, YES, job.receivedAt);
      return;
    }
    if (!job) {
      job = [RNWAJob new];
      job.url = url;
      job.name = name;
      job.headers = headers;
      job.limit = limit;
      job.timeout = timeout;
      job.share = acceptPreload;
      [Jobs addObject:job];
    }
    if (background && acceptPreload) job.preloaded = YES;
    RNWASubscriber *s = [RNWASubscriber new];
    s.owner = owner;
    s.token = token;
    s.completion = completion;
    s.timeout = timeout;
    s.background = background;
    [job.subscribers addObject:s];
    if (job.running) [self deadline:s job:job];
    if (!background) job.task.priority = NSURLSessionTaskPriorityHigh;
    [self drain];
  }
}

+ (void)promote:(NSString *)token owner:(id)owner
{
  @synchronized (self) {
    for (RNWAJob *job in Jobs) {
      for (RNWASubscriber *s in job.subscribers) {
        if (s.owner == owner && [s.token isEqualToString:token]) {
          s.background = NO;
          job.task.priority = NSURLSessionTaskPriorityHigh;
          [self drain];
          return;
        }
      }
    }
  }
}

+ (void)cancel:(NSString *)token owner:(id)owner
{
  @synchronized (self) {
    for (RNWAJob *job in Jobs.copy) {
      for (RNWASubscriber *s in job.subscribers.copy) {
        if (s.owner != owner || (token && (!s.background || ![s.token isEqualToString:token]))) continue;
        [job.subscribers removeObject:s];
        [self stopIfUnused:job];
        s.completion(0, nil, nil, [NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCancelled userInfo:nil], NO, 0);
      }
    }
    [self drain];
  }
}

+ (BOOL)discard:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
{
  @synchronized (self) {
    RNWAJob *job = [self find:url namespace:name headers:headers];
    if (!job) return NO;
    job.nativeInterest = NO;
    job.share = NO;
    [self stopIfUnused:job];
    [self drain];
    return YES;
  }
}
@end
