#import "RNWAWebViewPrewarmer.h"

NS_ASSUME_NONNULL_BEGIN

extern NSNotificationName const RNWAViewWarmupChanged;

@interface RNWAWebViewPrewarmer (Internal)
+ (BOOL)claim:(NSString *)name owner:(id)owner token:(NSString *)token;
+ (BOOL)releaseOwner:(id)owner token:(nullable NSString *)token;
+ (void)expireAt:(NSTimeInterval)now;
+ (void)clear;
@end

NS_ASSUME_NONNULL_END
