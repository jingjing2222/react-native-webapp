#import "RNWADocumentFiles.h"
#import "RNWADocumentStore.h"
#import "RNWAPreloader+Internal.h"
#import "RNWAWebViewPrewarmer+Internal.h"
#import <CommonCrypto/CommonDigest.h>
#import <RNWebAppSpec/RNWebAppSpec.h>
#import <Security/Security.h>
#import <WebKit/WebKit.h>

static const NSUInteger MaxBytes = 16 * 1024 * 1024;

static NSDictionary *Fields(NSString *json)
{
  NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
  id value = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  return [value isKindOfClass:NSDictionary.class] ? value : nil;
}

static WKWebView *FindWebView(UIView *parent)
{
  if ([parent isKindOfClass:WKWebView.class]) return (WKWebView *)parent;
  for (UIView *child in parent.subviews) {
    WKWebView *web = FindWebView(child);
    if (web) return web;
  }
  return nil;
}

@interface RNWebApp : NativeWebAppSpecBase <NativeWebAppSpec>
@end

@implementation RNWebApp {
  RNWADocumentStore *_documents;
  dispatch_queue_t _worker;
  dispatch_queue_t _fileWorker;
  RNWADocumentFiles *_files;
}
RCT_EXPORT_MODULE(RNWebApp)
@synthesize viewRegistry_DEPRECATED = _viewRegistry_DEPRECATED;

+ (BOOL)requiresMainQueueSetup { return NO; }

- (instancetype)init
{
  if ((self = [super init])) {
    _files = [RNWADocumentFiles new];
    _fileWorker = dispatch_queue_create("com.reactnativewebapp.files", DISPATCH_QUEUE_SERIAL);
    _documents = [RNWADocumentStore new];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(warmupChanged:)
        name:RNWAViewWarmupChanged object:nil];
    _worker = dispatch_queue_create("com.reactnativewebapp.document", DISPATCH_QUEUE_SERIAL);
  }
  return self;
}

- (void)warmupChanged:(NSNotification *)notification
{
  [self emitOnWarmupChanged:notification.object];
}

- (NSNumber *)prewarmView:(NSString *)slot
{
  return @([RNWAWebViewPrewarmer prewarmSlot:slot]);
}

- (NSNumber *)cancelViewWarmup:(NSString *)slot
{
  return @([RNWAWebViewPrewarmer cancelSlot:slot]);
}

- (NSNumber *)claimViewWarmup:(NSString *)slot token:(NSString *)token
{
  return @([RNWAWebViewPrewarmer claim:slot owner:self token:token]);
}

- (NSNumber *)releaseViewWarmup:(NSString *)token
{
  return @([RNWAWebViewPrewarmer releaseOwner:self token:token]);
}

- (NSDictionary *)store:(NSData *)data url:(NSString *)url limit:(NSUInteger)limit
{
  if (data.length == 0 || data.length > MIN(limit, MaxBytes) ||
      ![[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]) return nil;
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  NSMutableString *hex = [NSMutableString stringWithCapacity:64];
  for (unsigned char byte : digest) [hex appendFormat:@"%02x", byte];
  NSString *token = [_documents insertBody:data url:url];
  if (!token) return nil;
  return @{@"id": token, @"sha256": hex, @"size": @(data.length)};
}

- (void)download:(NSString *)url headers:(NSString *)headers timeoutMs:(double)timeoutMs
        maxBytes:(double)maxBytes resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self startDownload:url headers:headers timeoutMs:timeoutMs maxBytes:maxBytes cacheNamespace:@"default"
                token:@"" background:NO acceptPreload:NO resolve:resolve reject:reject];
}

- (void)startDownload:(NSString *)url headers:(NSString *)headers timeoutMs:(double)timeoutMs
             maxBytes:(double)maxBytes cacheNamespace:(NSString *)name token:(NSString *)token
           background:(BOOL)background acceptPreload:(BOOL)acceptPreload
              resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  NSURL *target = [NSURL URLWithString:url];
  if (![target.scheme.lowercaseString isEqualToString:@"https"] || !target.host || target.user || target.password) {
    reject(@"RNWA_URL", @"Expected a public HTTPS URL", nil);
    return;
  }
  NSUInteger limit = MIN((NSUInteger)maxBytes, MaxBytes);
  [RNWAPreloader loadURL:url namespace:name headers:Fields(headers) owner:self token:token
               timeoutMs:(NSUInteger)timeoutMs limit:limit background:background acceptPreload:acceptPreload
              completion:^(NSInteger status, NSDictionary *fields, NSData *data, NSError *error,
                           BOOL preloaded, int64_t receivedAt) {
    if (error) {
      reject(@"RNWA_DOWNLOAD", error.localizedDescription, error);
      return;
    }
    dispatch_async(self->_worker, ^{
      NSDictionary *ref = data.length ? [self store:data url:url limit:limit] : nil;
      if (data.length && !ref) {
        reject(@"RNWA_DOCUMENT", @"Expected valid UTF-8 HTML within maxBytes", nil);
        return;
      }
      NSData *json = [NSJSONSerialization dataWithJSONObject:fields options:0 error:nil];
      NSString *metadata = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
      resolve(@{@"status": @(status), @"headers": metadata, @"document": ref ?: NSNull.null,
                @"preloaded": @(preloaded), @"receivedAt": @(receivedAt)});
    });
  }];
}

- (void)promoteDownload:(NSString *)token
{
  [RNWAPreloader promote:token owner:self];
}

- (void)cancelDownload:(NSString *)token
{
  [RNWAPreloader cancel:token owner:self];
}

- (NSNumber *)reconcilePreload:(NSString *)url headers:(NSString *)headers cacheNamespace:(NSString *)name
                      storedAt:(double)storedAt documentId:(NSString *)token responseHeaders:(NSString *)fields
                     expiresAt:(double)expiresAt
{
  NSDictionary *document = token.length ? [_documents document:token] : nil;
  NSData *body = [document[@"url"] isEqualToString:url] ? document[@"body"] : nil;
  return @([RNWAPreloader reconcile:url namespace:name headers:Fields(headers) storedAt:(int64_t)storedAt
                                 body:body fields:body ? Fields(fields) : nil expiresAt:(int64_t)expiresAt]);
}

- (void)discardPreload:(NSString *)url headers:(NSString *)headers cacheNamespace:(NSString *)name
               resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  resolve(@([RNWAPreloader discard:url namespace:name headers:Fields(headers)]));
}

- (void)invalidate
{
  [NSNotificationCenter.defaultCenter removeObserver:self name:RNWAViewWarmupChanged object:nil];
  [RNWAWebViewPrewarmer releaseOwner:self token:nil];
  [RNWAPreloader cancel:nil owner:self];
}

- (void)importHTML:(NSString *)url html:(NSString *)html maxBytes:(double)maxBytes
           resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_worker, ^{
    NSDictionary *ref = [self store:[html dataUsingEncoding:NSUTF8StringEncoding] url:url limit:(NSUInteger)maxBytes];
    if (ref) resolve(ref);
    else reject(@"RNWA_DOCUMENT", @"Empty, invalid or oversized HTML", nil);
  });
}

- (NSNumber *)contains:(NSString *)token
{
  return @([_documents document:token] != nil);
}

- (void)restoreDocument:(NSString *)key url:(NSString *)url maxBytes:(double)maxBytes
                resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_fileWorker, ^{
    NSUInteger limit = MIN((NSUInteger)maxBytes, MaxBytes);
    NSError *error = nil;
    NSDictionary *saved = [self->_files read:key limit:limit error:&error];
    if (!saved) {
      if (error) reject(@"RNWA_FILE", error.localizedDescription, error);
      else resolve(nil);
      return;
    }
    NSDictionary *ref = [self store:saved[@"body"] url:url limit:limit];
    if (!ref) {
      reject(@"RNWA_FILE", @"Invalid cached document", nil);
      return;
    }
    resolve(@{@"metadata": saved[@"metadata"], @"document": ref});
  });
}

- (void)persistDocument:(NSString *)key id:(NSString *)token metadata:(NSString *)metadata
               expected:(NSString *)expected
                resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  NSData *body = [_documents document:token][@"body"];
  if (!body) {
    reject(@"RNWA_DOCUMENT", @"Document evicted before persistence", nil);
    return;
  }
  dispatch_async(_fileWorker, ^{
    NSError *error = nil;
    BOOL saved = [self->_files matches:key expected:expected error:&error] &&
      [self->_files write:key metadata:metadata body:body error:&error];
    if (error) reject(@"RNWA_FILE", error.localizedDescription, error);
    else resolve(@(saved));
  });
}

- (void)updateMetadata:(NSString *)key expected:(NSString *)expected metadata:(NSString *)metadata
               resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_fileWorker, ^{
    NSError *error = nil;
    BOOL saved = [self->_files updateMetadata:key expected:expected metadata:metadata error:&error];
    if (error) reject(@"RNWA_FILE", error.localizedDescription, error);
    else resolve(@(saved));
  });
}

- (void)removeDocument:(NSString *)key expected:(NSString *)expected
               resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_fileWorker, ^{
    NSError *error = nil;
    BOOL removed = [self->_files matches:key expected:expected error:&error] &&
      [self->_files remove:key error:&error];
    if (error) reject(@"RNWA_FILE", error.localizedDescription, error);
    else resolve(@(removed));
  });
}

- (void)verifySignature:(NSString *)key payload:(NSString *)payload signature:(NSString *)signature
                resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_worker, ^{
    NSData *point = [[NSData alloc] initWithBase64EncodedString:key options:0];
    NSData *sig = [[NSData alloc] initWithBase64EncodedString:signature options:0];
    if (point.length != 65 || !sig.length) {
      resolve(@NO);
      return;
    }
    NSDictionary *attributes = @{(__bridge id)kSecAttrKeyType: (__bridge id)kSecAttrKeyTypeECSECPrimeRandom,
                                 (__bridge id)kSecAttrKeyClass: (__bridge id)kSecAttrKeyClassPublic,
                                 (__bridge id)kSecAttrKeySizeInBits: @256};
    SecKeyRef publicKey = SecKeyCreateWithData((__bridge CFDataRef)point, (__bridge CFDictionaryRef)attributes, NULL);
    NSData *message = [payload dataUsingEncoding:NSUTF8StringEncoding];
    BOOL valid = publicKey && SecKeyVerifySignature(publicKey, kSecKeyAlgorithmECDSASignatureMessageX962SHA256,
                             (__bridge CFDataRef)message, (__bridge CFDataRef)sig, NULL);
    if (publicKey) CFRelease(publicKey);
    resolve(@(valid));
  });
}

- (void)display:(double)tag id:(NSString *)token url:(NSString *)url headers:(NSString *)headers
        resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  NSDictionary *document = [_documents document:token];
  if (![document[@"url"] isEqualToString:[url componentsSeparatedByString:@"#"].firstObject]) {
    reject(@"RNWA_DOCUMENT", @"Missing document or mismatched URL", nil);
    return;
  }
  NSURL *target = [NSURL URLWithString:url];
  NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:target statusCode:200
                                                          HTTPVersion:@"HTTP/1.1" headerFields:Fields(headers)];
  dispatch_async(dispatch_get_main_queue(), ^{
    [self load:@(tag) response:response data:document[@"body"] attempts:60 resolve:resolve reject:reject];
  });
}

- (void)load:(NSNumber *)tag response:(NSHTTPURLResponse *)response data:(NSData *)data
    attempts:(NSInteger)attempts resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  // The host creates WKWebView in didMoveToWindow. A preloaded document can
  // arrive before Fabric commits the corresponding mount transaction.
  UIView *host = [_viewRegistry_DEPRECATED viewForReactTag:tag];
  WKWebView *view = FindWebView(host);
  if (!view && attempts > 0) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 16 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
      [self load:tag response:response data:data attempts:attempts - 1 resolve:resolve reject:reject];
    });
    return;
  }
  if (!view || ![view loadSimulatedRequest:[NSURLRequest requestWithURL:response.URL]
                                 response:response responseData:data]) {
    reject(@"RNWA_DISPLAY", @"Cannot display the document in the mounted WKWebView", nil);
    return;
  }
  resolve(nil);
}

- (void)probe:(double)tag url:(NSString *)url paint:(BOOL)paint resolve:(RCTPromiseResolveBlock)resolve
{
  NSNumber *unavailable = paint ? @(-2) : @NO;
  NSString *script = paint
    ? @"(()=>{const p=performance.getEntriesByName('first-contentful-paint','paint')[0];"
      @"return p&&Number.isFinite(p.startTime)?p.startTime:-1})()"
    : @"window.__RNWA_BOOT_ERROR__ === true";
  dispatch_async(dispatch_get_main_queue(), ^{
    WKWebView *view = FindWebView([self->_viewRegistry_DEPRECATED viewForReactTag:@(tag)]);
    if (![view.URL.absoluteString isEqualToString:url]) {
      resolve(unavailable);
      return;
    }
    [view evaluateJavaScript:script completionHandler:^(id result, NSError *error) {
      if (error || ![view.URL.absoluteString isEqualToString:url] || ![result isKindOfClass:NSNumber.class])
        resolve(unavailable);
      else resolve(paint ? result : @([result isEqual:@YES]));
    }];
  });
}

- (void)startupFailed:(double)tag url:(NSString *)url
              resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self probe:tag url:url paint:NO resolve:resolve];
}

- (void)readFCP:(double)tag url:(NSString *)url
        resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self probe:tag url:url paint:YES resolve:resolve];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeWebAppSpecJSI>(params);
}
@end
