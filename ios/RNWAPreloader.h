#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Speculate on public, app-owned HTTPS screens before starting React Native. */
@interface RNWAPreloader : NSObject
/** YES means admitted or already requested. Verification happens on handoff. */
+ (BOOL)preloadURL:(NSString *)url NS_SWIFT_NAME(preload(_:));
+ (BOOL)preloadURL:(NSString *)url
         namespace:(NSString *)name
           headers:(NSDictionary<NSString *, NSString *> *)headers
    NS_SWIFT_NAME(preload(_:namespace:headers:));
/** Release the native interest. Active RN subscribers keep their transfer. */
+ (BOOL)cancelURL:(NSString *)url NS_SWIFT_NAME(cancel(_:));
+ (BOOL)cancelURL:(NSString *)url
        namespace:(NSString *)name
          headers:(NSDictionary<NSString *, NSString *> *)headers
    NS_SWIFT_NAME(cancel(_:namespace:headers:));
@end

NS_ASSUME_NONNULL_END
