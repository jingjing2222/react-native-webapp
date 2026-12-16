#import "RNWAPreloader.h"

typedef void (^RNWAReply)(NSInteger status, NSDictionary *headers, NSData *data, NSError *error,
                          BOOL preloaded, int64_t receivedAt);

@interface RNWAPreloader (Internal)
+ (void)loadURL:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
          owner:(id)owner token:(NSString *)token timeoutMs:(NSUInteger)timeout limit:(NSUInteger)limit
     background:(BOOL)background acceptPreload:(BOOL)acceptPreload completion:(RNWAReply)completion;
+ (void)promote:(NSString *)token owner:(id)owner;
+ (void)cancel:(NSString *)token owner:(id)owner;
+ (BOOL)discard:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers;
+ (NSInteger)reconcile:(NSString *)url namespace:(NSString *)name headers:(NSDictionary *)headers
              storedAt:(int64_t)storedAt body:(NSData *)body fields:(NSDictionary *)fields expiresAt:(int64_t)expiresAt;
@end
