#import "RNWAWebViewPrewarmer+Internal.h"
#import <TargetConditionals.h>
#if TARGET_OS_IOS
#import <UIKit/UIKit.h>
#endif

NSNotificationName const RNWAViewWarmupChanged = @"RNWAViewWarmupChanged";

// A reservation contains no URL, rendered page, view or strong reference to React.
static NSString *slot;
static NSTimeInterval expires;
static __weak id holder;
static NSString *claimToken;
static const NSTimeInterval lifetime = 15;
static BOOL timerPending;

@implementation RNWAWebViewPrewarmer

+ (void)initialize
{
#if TARGET_OS_IOS
  if (self != RNWAWebViewPrewarmer.class) return;
  for (NSString *notification in @[UIApplicationDidReceiveMemoryWarningNotification,
                                   UIApplicationDidEnterBackgroundNotification]) {
    [NSNotificationCenter.defaultCenter addObserverForName:notification object:nil queue:nil
      usingBlock:^(NSNotification *note) { [RNWAWebViewPrewarmer clear]; }];
  }
#endif
}

+ (void)notify
{
  NSString *name = slot ?: @"";
  dispatch_async(dispatch_get_main_queue(), ^{
    [NSNotificationCenter.defaultCenter postNotificationName:RNWAViewWarmupChanged object:name];
  });
}

// Keep one timer, including when callers refresh the same hint on every hover.
+ (void)scheduleExpiry:(NSTimeInterval)delay
{
  if (timerPending) return;
  timerPending = YES;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delay * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{
    @synchronized (RNWAWebViewPrewarmer.class) {
      timerPending = NO;
      NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
      [self expireAt:now];
      if (slot) [self scheduleExpiry:expires - now];
    }
  });
}

+ (BOOL)prewarmSlot:(NSString *)name
{
  if (!name.length || name.length > 128) return NO;
  NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:
      @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-"];
  if ([name rangeOfCharacterFromSet:allowed.invertedSet].location != NSNotFound) return NO;
  @synchronized (RNWAWebViewPrewarmer.class) {
    NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
    BOOL refresh = [slot isEqualToString:name] && now < expires;
    expires = now + lifetime;
    if (refresh) return YES;
    holder = nil;
    claimToken = nil;
    slot = [name copy];
    [self notify];
    [self scheduleExpiry:lifetime];
    return YES;
  }
}

+ (BOOL)claim:(NSString *)name owner:(id)owner token:(NSString *)token
{
  @synchronized (RNWAWebViewPrewarmer.class) {
    if (![slot isEqualToString:name] || NSProcessInfo.processInfo.systemUptime >= expires) return NO;
    id current = holder;
    if (current) return current == owner && [claimToken isEqualToString:token];
    holder = owner;
    claimToken = [token copy];
    return YES;
  }
}

+ (BOOL)releaseOwner:(id)owner token:(NSString *)token
{
  @synchronized (RNWAWebViewPrewarmer.class) {
    if (!owner || holder != owner || (token && ![claimToken isEqualToString:token])) return NO;
    holder = nil;
    claimToken = nil;
    [self notify];
    return YES;
  }
}

+ (void)clear
{
  @synchronized (RNWAWebViewPrewarmer.class) {
    if (!slot) return;
    slot = nil;
    holder = nil;
    claimToken = nil;
    [self notify];
  }
}

+ (BOOL)cancelSlot:(NSString *)name
{
  @synchronized (RNWAWebViewPrewarmer.class) {
    if (![slot isEqualToString:name]) return NO;
    [self clear];
    return YES;
  }
}

+ (void)expireAt:(NSTimeInterval)now
{
  @synchronized (RNWAWebViewPrewarmer.class) {
    if (now >= expires) [self clear];
  }
}

@end
