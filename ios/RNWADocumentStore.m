#import "RNWADocumentStore.h"

@implementation RNWADocumentStore {
  NSMutableDictionary<NSString *, NSDictionary *> *_entries;
  NSMutableArray<NSString *> *_order;
  NSUInteger _maxBytes;
  NSUInteger _maxDocuments;
  NSUInteger _used;
}

- (instancetype)init
{
  return [self initWithMaxBytes:32 * 1024 * 1024 maxDocuments:128];
}

- (instancetype)initWithMaxBytes:(NSUInteger)bytes maxDocuments:(NSUInteger)count
{
  if ((self = [super init])) {
    _entries = [NSMutableDictionary dictionary];
    _order = [NSMutableArray array];
    _maxBytes = bytes;
    _maxDocuments = count;
  }
  return self;
}

- (NSString *)insertBody:(NSData *)body url:(NSString *)url
{
  if (!_maxDocuments || !body.length || body.length > _maxBytes) return nil;
  NSString *token = NSUUID.UUID.UUIDString;
  // NSCache can discard the handle between a successful insert and the first
  // display. Remove older documents before publishing the new handle instead.
  @synchronized (self) {
    while (_order.count >= _maxDocuments || _used > _maxBytes - body.length) {
      NSString *oldest = _order.firstObject;
      NSData *removed = _entries[oldest][@"body"];
      _used -= removed.length;
      [_entries removeObjectForKey:oldest];
      [_order removeObjectAtIndex:0];
    }
    _entries[token] = @{@"body": body, @"url": url};
    [_order addObject:token];
    _used += body.length;
  }
  return token;
}

- (NSDictionary *)document:(NSString *)token
{
  @synchronized (self) {
    NSDictionary *entry = _entries[token];
    if (entry && ![_order.lastObject isEqualToString:token]) {
      [_order removeObject:token];
      [_order addObject:token];
    }
    return entry;
  }
}

@end
