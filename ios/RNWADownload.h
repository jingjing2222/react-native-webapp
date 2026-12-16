#import <Foundation/Foundation.h>

typedef void (^RNWACompletion)(NSInteger status, NSDictionary<NSString *, NSString *> *headers,
                               NSData *body, NSError *error);

@interface RNWADownload : NSObject <NSURLSessionDataDelegate>
+ (BOOL)acceptsContentType:(NSString *)contentType;
+ (NSURLSessionDataTask *)task:(NSURLRequest *)request
        limit:(NSUInteger)limit
      timeout:(NSTimeInterval)timeout
   completion:(RNWACompletion)completion;
@end
