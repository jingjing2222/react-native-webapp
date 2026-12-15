#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

// All methods run on the module's serial IO queue.
@interface RNWADocumentFiles : NSObject
- (instancetype)initWithDirectory:(NSURL *)directory maxBytes:(NSUInteger)bytes maxFiles:(NSUInteger)files;
- (nullable NSDictionary *)read:(NSString *)key limit:(NSUInteger)limit error:(NSError **)error;
- (BOOL)matches:(NSString *)key expected:(NSString *)expected error:(NSError **)error;
- (BOOL)updateMetadata:(NSString *)key expected:(NSString *)expected metadata:(NSString *)metadata error:(NSError **)error;
- (BOOL)write:(NSString *)key metadata:(NSString *)metadata body:(NSData *)body error:(NSError **)error;
- (BOOL)remove:(NSString *)key error:(NSError **)error;
@end

NS_ASSUME_NONNULL_END
