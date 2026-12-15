#import "RNWADownload.h"

@implementation RNWADownload {
  NSUInteger _limit;
  NSInteger _status;
  NSDictionary<NSString *, NSString *> *_headers;
  NSMutableData *_data;
  RNWACompletion _completion;
}

+ (void)start:(NSURLRequest *)request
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
  [[session dataTaskWithRequest:request] resume];
  [session finishTasksAndInvalidate];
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
  if (_status != 200 || ![http.MIMEType.lowercaseString isEqualToString:@"text/html"] ||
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
}
@end
