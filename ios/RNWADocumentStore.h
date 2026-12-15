#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

// Bounded, least-recently-used native document handles. Shared by the network,
// file and WebView queues. A caller holding a returned document keeps it alive.
@interface RNWADocumentStore : NSObject
- (instancetype)initWithMaxBytes:(NSUInteger)bytes maxDocuments:(NSUInteger)count;
- (nullable NSString *)insertBody:(NSData *)body url:(NSString *)url;
- (nullable NSDictionary *)document:(NSString *)token;
@end

NS_ASSUME_NONNULL_END
