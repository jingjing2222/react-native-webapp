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
  uint32_t header[2] = {0, 0};
  if (record.length >= sizeof(header)) [record getBytes:header length:sizeof(header)];
  NSUInteger count = CFSwapInt32BigToHost(header[1]);
  NSUInteger start = sizeof(header) + count;
  if (CFSwapInt32BigToHost(header[0]) != Magic || !count || count > MetadataLimit ||
      start >= record.length || record.length - start > limit) {
    *error = InvalidRecord();
    return nil;
  }
  NSString *metadata = [[NSString alloc] initWithBytes:(const char *)record.bytes + sizeof(header)
                                               length:count encoding:NSUTF8StringEncoding];
  if (!metadata) {
    *error = InvalidRecord();
    return nil;
  }
  NSData *body = [record subdataWithRange:NSMakeRange(start, record.length - start)];
  [file setResourceValue:NSDate.date forKey:NSURLContentModificationDateKey error:NULL];
  return @{@"metadata": metadata, @"body": body};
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
  [self trim:file size:record.length];
  return YES;
}

- (BOOL)remove:(NSString *)key error:(NSError **)error
{
  NSError *failure = nil;
  if ([NSFileManager.defaultManager removeItemAtURL:[self file:key] error:&failure] || IsMissing(failure)) return YES;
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
    NSUInteger size = [entry[@"size"] unsignedIntegerValue];
    if (count >= _maxFiles || total + size > _maxBytes) {
      [manager removeItemAtURL:entry[@"file"] error:NULL];
    } else {
      count++;
      total += size;
    }
  }
}

@end
