#import "RNWADocumentFiles.h"
#import <CommonCrypto/CommonDigest.h>

static const NSUInteger MetadataLimit = 64 * 1024;
static const uint32_t Magic = 0x524e5732; // RNW2

static BOOL IsMissing(NSError *error)
{
  return [error.domain isEqualToString:NSCocoaErrorDomain] &&
    (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError);
}

static NSError *InvalidRecord(void)
{
  return [NSError errorWithDomain:@"RNWebApp" code:1
                         userInfo:@{NSLocalizedDescriptionKey: @"Invalid web app record"}];
}

static NSData *Digest(NSData *data)
{
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  return [NSData dataWithBytes:digest length:sizeof(digest)];
}

static NSURL *Overlay(NSURL *file)
{
  return [file URLByAppendingPathExtension:@"meta"];
}

static NSUInteger FileSize(NSURL *file)
{
  NSNumber *size = nil;
  [file getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
  return size.unsignedIntegerValue;
}

static NSUInteger HeaderLength(NSData *data)
{
  uint32_t header[2] = {0, 0};
  if (data.length >= sizeof(header)) [data getBytes:header length:sizeof(header)];
  NSUInteger count = CFSwapInt32BigToHost(header[1]);
  return CFSwapInt32BigToHost(header[0]) != Magic || count > MetadataLimit ? 0 : count;
}

// Same format as DocumentFiles.java. A leftover overlay from another
// generation must never change the headers of a newly committed body.
static NSString *EffectiveMetadata(NSURL *file, NSData *base, NSError **error)
{
  NSURL *overlay = Overlay(file);
  NSNumber *length = nil;
  NSError *failure = nil;
  if ([overlay getResourceValue:&length forKey:NSURLFileSizeKey error:&failure]) {
    if (length.unsignedIntegerValue <= CC_SHA256_DIGEST_LENGTH ||
        length.unsignedIntegerValue > CC_SHA256_DIGEST_LENGTH + MetadataLimit) {
      *error = InvalidRecord();
      return nil;
    }
    NSData *update = [NSData dataWithContentsOfURL:overlay options:0 error:&failure];
    if (update && update.length == length.unsignedIntegerValue &&
        !memcmp(update.bytes, Digest(base).bytes, CC_SHA256_DIGEST_LENGTH)) {
      base = [update subdataWithRange:NSMakeRange(CC_SHA256_DIGEST_LENGTH, update.length - CC_SHA256_DIGEST_LENGTH)];
    }
  }
  if (failure && !IsMissing(failure)) {
    *error = failure;
    return nil;
  }
  NSString *text = [[NSString alloc] initWithData:base encoding:NSUTF8StringEncoding];
  if (!text) *error = InvalidRecord();
  return text;
}

@implementation RNWADocumentFiles {
  NSURL *_root;
  NSUInteger _maxBytes;
  NSUInteger _maxFiles;
}

- (instancetype)init
{
  NSURL *cache = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory
                                                     inDomains:NSUserDomainMask].firstObject;
  NSURL *root = [cache URLByAppendingPathComponent:@"react-native-webapp/v2" isDirectory:YES];
  return [self initWithDirectory:root maxBytes:64 * 1024 * 1024 maxFiles:128];
}

- (instancetype)initWithDirectory:(NSURL *)directory maxBytes:(NSUInteger)bytes maxFiles:(NSUInteger)files
{
  if ((self = [super init])) {
    _root = directory;
    _maxBytes = bytes;
    _maxFiles = files;
  }
  return self;
}

- (NSURL *)file:(NSString *)key
{
  NSData *data = [key dataUsingEncoding:NSUTF8StringEncoding];
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  NSMutableString *name = [NSMutableString stringWithCapacity:69];
  for (NSUInteger i = 0; i < sizeof(digest); i++) [name appendFormat:@"%02x", digest[i]];
  [name appendString:@".rnwa"];
  return [_root URLByAppendingPathComponent:name isDirectory:NO];
}

- (NSDictionary *)read:(NSString *)key limit:(NSUInteger)limit error:(NSError **)error
{
  NSURL *file = [self file:key];
  NSError *failure = nil;
  NSNumber *length;
  if (![file getResourceValue:&length forKey:NSURLFileSizeKey error:&failure]) {
    if (!IsMissing(failure)) *error = failure;
    return nil;
  }
  if (length.unsignedLongLongValue > 8 + MetadataLimit + limit) {
    *error = InvalidRecord();
    return nil;
  }
  NSData *record = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:&failure];
  if (!record) {
    if (!IsMissing(failure)) *error = failure;
    return nil;
  }
  NSUInteger count = HeaderLength(record);
  NSUInteger start = 8 + count;
  if (!count || start >= record.length || record.length - start > limit) {
    *error = InvalidRecord();
    return nil;
  }
  NSString *metadata = EffectiveMetadata(file, [record subdataWithRange:NSMakeRange(8, count)], error);
  if (!metadata) return nil;
  NSData *body = [record subdataWithRange:NSMakeRange(start, record.length - start)];
  [file setResourceValue:NSDate.date forKey:NSURLContentModificationDateKey error:NULL];
  return @{@"metadata": metadata, @"body": body};
}

// Read just the RNW2 header and manifest for a conditional operation.
- (NSData *)current:(NSURL *)file expected:(NSString *)expected error:(NSError **)error
{
  NSError *failure = nil;
  NSFileHandle *handle = [NSFileHandle fileHandleForReadingFromURL:file error:&failure];
  if (!handle) {
    if (!IsMissing(failure)) *error = failure;
    return nil;
  }
  NSUInteger count = HeaderLength([handle readDataUpToLength:8 error:&failure]);
  NSData *base = count ? [handle readDataUpToLength:count error:&failure] : nil;
  [handle closeAndReturnError:NULL];
  if (!count || base.length != count || FileSize(file) <= 8 + count) {
    *error = failure ?: InvalidRecord();
    return nil;
  }
  return [EffectiveMetadata(file, base, error) isEqualToString:expected] ? base : nil;
}

- (BOOL)matches:(NSString *)key expected:(NSString *)expected error:(NSError **)error
{
  return !expected.length || [self current:[self file:key] expected:expected error:error] != nil;
}

- (BOOL)updateMetadata:(NSString *)key expected:(NSString *)expected metadata:(NSString *)metadata error:(NSError **)error
{
  NSURL *file = [self file:key];
  NSData *base = [self current:file expected:expected error:error];
  if (!base) return NO;
  NSData *text = [metadata dataUsingEncoding:NSUTF8StringEncoding];
  NSUInteger total = FileSize(file) + CC_SHA256_DIGEST_LENGTH + text.length;
  if (!text.length || text.length > MetadataLimit || total > _maxBytes) {
    *error = InvalidRecord();
    return NO;
  }
  NSMutableData *update = [Digest(base) mutableCopy];
  [update appendData:text];
  if (![update writeToURL:Overlay(file) options:NSDataWritingAtomic error:error]) return NO;
  [file setResourceValue:NSDate.date forKey:NSURLContentModificationDateKey error:NULL];
  [self trim:file size:total];
  return YES;
}

- (BOOL)write:(NSString *)key metadata:(NSString *)metadata body:(NSData *)body error:(NSError **)error
{
  NSData *text = [metadata dataUsingEncoding:NSUTF8StringEncoding];
  if (!text.length || text.length > MetadataLimit || !body.length || 8 + text.length + body.length > _maxBytes) {
    *error = InvalidRecord();
    return NO;
  }
  if (![NSFileManager.defaultManager createDirectoryAtURL:_root withIntermediateDirectories:YES
                                              attributes:nil error:error]) return NO;
  uint32_t header[] = {CFSwapInt32HostToBig(Magic), CFSwapInt32HostToBig((uint32_t)text.length)};
  NSMutableData *record = [NSMutableData dataWithCapacity:sizeof(header) + text.length + body.length];
  [record appendBytes:header length:sizeof(header)];
  [record appendData:text];
  [record appendData:body];
  NSURL *file = [self file:key];
  if (![record writeToURL:file options:NSDataWritingAtomic error:error]) return NO;
  [NSFileManager.defaultManager removeItemAtURL:Overlay(file) error:NULL];
  [self trim:file size:record.length];
  return YES;
}

- (BOOL)remove:(NSString *)key error:(NSError **)error
{
  NSError *failure = nil;
  NSURL *file = [self file:key];
  if ([NSFileManager.defaultManager removeItemAtURL:file error:&failure] || IsMissing(failure)) {
    [NSFileManager.defaultManager removeItemAtURL:Overlay(file) error:NULL];
    return YES;
  }
  *error = failure;
  return NO;
}

- (void)trim:(NSURL *)keep size:(NSUInteger)total
{
  NSFileManager *manager = NSFileManager.defaultManager;
  NSArray *keys = @[NSURLFileSizeKey, NSURLContentModificationDateKey, NSURLIsRegularFileKey];
  NSArray *files = [manager contentsOfDirectoryAtURL:_root includingPropertiesForKeys:keys
                                            options:NSDirectoryEnumerationSkipsHiddenFiles error:NULL];
  NSMutableArray *entries = [NSMutableArray new];
  for (NSURL *file in files) {
    if ([file.lastPathComponent hasSuffix:@".rnwa.meta"] &&
        ![manager fileExistsAtPath:file.URLByDeletingPathExtension.path]) {
      [manager removeItemAtURL:file error:NULL];
    }
    if (![file.pathExtension isEqualToString:@"rnwa"] || [file.lastPathComponent isEqualToString:keep.lastPathComponent]) continue;
    NSDictionary *info = [file resourceValuesForKeys:keys error:NULL];
    if (![info[NSURLIsRegularFileKey] boolValue]) continue;
    [entries addObject:@{@"file": file, @"size": info[NSURLFileSizeKey] ?: @0,
                        @"modified": info[NSURLContentModificationDateKey] ?: NSDate.distantPast}];
  }
  [entries sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
    return [b[@"modified"] compare:a[@"modified"]];
  }];
  NSUInteger count = 1;
  for (NSDictionary *entry in entries) {
    NSURL *overlay = Overlay(entry[@"file"]);
    NSUInteger size = [entry[@"size"] unsignedIntegerValue] + FileSize(overlay);
    if (count >= _maxFiles || total + size > _maxBytes) {
      [manager removeItemAtURL:entry[@"file"] error:NULL];
      [manager removeItemAtURL:overlay error:NULL];
    } else {
      count++;
      total += size;
    }
  }
}

@end
