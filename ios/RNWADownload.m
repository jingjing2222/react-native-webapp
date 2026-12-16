#import "RNWADownload.h"

@implementation RNWADownload {
  NSUInteger _limit;
  NSInteger _status;
  NSDictionary<NSString *, NSString *> *_headers;
  NSMutableData *_data;
  RNWACompletion _completion;
}

// Check the declared encoding before consuming any bytes. The browser can
// navigate to documents that the UTF-8 store cannot represent.
+ (BOOL)acceptsContentType:(NSString *)contentType
{
  NSArray<NSString *> *parts = [contentType.lowercaseString componentsSeparatedByString:@";"];
  NSCharacterSet *space = NSCharacterSet.whitespaceAndNewlineCharacterSet;
  if (![[parts.firstObject stringByTrimmingCharactersInSet:space] isEqualToString:@"text/html"]) return NO;
  for (NSUInteger i = 1; i < parts.count; i++) {
    NSArray<NSString *> *param = [parts[i] componentsSeparatedByString:@"="];
    if (![[param.firstObject stringByTrimmingCharactersInSet:space] isEqualToString:@"charset"]) continue;
    NSString *charset = [param.lastObject stringByTrimmingCharactersInSet:space];
    if (param.count != 2 || (![charset isEqualToString:@"utf-8"] && ![charset isEqualToString:@"\"utf-8\""])) return NO;
  }
  return YES;
}

+ (NSURLSessionDataTask *)task:(NSURLRequest *)request
        limit:(NSUInteger)limit
      timeout:(NSTimeInterval)timeout
   completion:(RNWACompletion)completion
{
  RNWADownload *delegate = [RNWADownload new];
  delegate->_completion = [completion copy];
  delegate->_limit = limit;
  NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  config.HTTPShouldSetCookies = NO;
  config.HTTPCookieStorage = nil;
  config.URLCredentialStorage = nil;
  config.URLCache = nil;
  config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  config.timeoutIntervalForResource = timeout;
  config.timeoutIntervalForRequest = timeout;
  // NSURLSession retains its delegate until invalidation. Its callback queue is serial.
  NSURLSession *session = [NSURLSession sessionWithConfiguration:config delegate:delegate delegateQueue:nil];
  return [session dataTaskWithRequest:request];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response
                    newRequest:(NSURLRequest *)request
             completionHandler:(void (^)(NSURLRequest *))completionHandler
{
  // The unmodified WebView can perform a real navigation if the response redirects.
  completionHandler(nil);
}

- (void)finish:(NSError *)error
{
  if (!_completion) return;
  _completion(_status, _headers, _data, error);
  _completion = nil;
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
    didReceiveResponse:(NSURLResponse *)response
     completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler
{
  NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
  _status = http.statusCode;
  NSMutableDictionary *fields = [NSMutableDictionary dictionary];
  for (NSString *name in http.allHeaderFields) {
    NSString *key = name.lowercaseString;
    fields[key] = [key hasPrefix:@"set-cookie"] ? @"" : [http.allHeaderFields[name] description];
  }
  _headers = fields;
  if (_status != 200 || ![RNWADownload acceptsContentType:fields[@"content-type"]] ||
      fields[@"set-cookie"] || fields[@"set-cookie2"]) {
    [self finish:nil];
    completionHandler(NSURLSessionResponseCancel);
    return;
  }
  if (http.expectedContentLength > (int64_t)_limit) {
    [self finish:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorDataLengthExceedsMaximum userInfo:nil]];
    completionHandler(NSURLSessionResponseCancel);
    return;
  }
  _data = [NSMutableData data];
  completionHandler(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data
{
  if (data.length > _limit - _data.length) {
    [self finish:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorDataLengthExceedsMaximum userInfo:nil]];
    [task cancel];
    return;
  }
  [_data appendData:data];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error
{
  [self finish:error];
  [session finishTasksAndInvalidate];
}
@end
