#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Request a single empty WebView in a matching React Native slot.
/// Calls made before the React tree is mounted are kept for up to 15 seconds.
@interface RNWAWebViewPrewarmer : NSObject
+ (BOOL)prewarmSlot:(NSString *)name NS_SWIFT_NAME(prewarm(_:));
+ (BOOL)cancelSlot:(NSString *)name NS_SWIFT_NAME(cancel(_:));
@end

NS_ASSUME_NONNULL_END
