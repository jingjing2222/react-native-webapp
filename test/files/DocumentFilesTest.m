#import <Foundation/Foundation.h>
#import "RNWADocumentFiles.h"
#import "RNWADownload.h"

int main(int argc, const char *argv[])
{
  @autoreleasepool {
    assert(argc == 2);
    NSString *types = [NSString stringWithContentsOfFile:@"test/files/content-types.txt"
                                              encoding:NSUTF8StringEncoding error:NULL];
    assert(types.length);
    [types enumerateLinesUsingBlock:^(NSString *line, BOOL *stop) {
      assert([RNWADownload acceptsContentType:[line substringFromIndex:2]] == [line hasPrefix:@"1 "]);
    }];
    NSURL *directory = [NSURL fileURLWithPath:@(argv[1]) isDirectory:YES];
    RNWADocumentFiles *files = [[RNWADocumentFiles alloc] initWithDirectory:directory maxBytes:200 maxFiles:2];
    NSString *key = @"../orders?tab=한글#test";
    NSString *metadata = @"{\"version\":2}";
    NSData *body = [@"<main>주문 🛍</main>" dataUsingEncoding:NSUTF8StringEncoding];
    NSError *error = nil;
    NSDictionary *saved = [files read:key limit:100 error:&error];
    assert(!error && [saved[@"metadata"] isEqualToString:metadata]);
    assert([saved[@"body"] isEqualToData:body]);
    assert(![files read:key limit:body.length - 1 error:&error] && error);
    error = nil;
    assert(![files write:key metadata:metadata body:[NSMutableData dataWithLength:201] error:&error] && error);
    error = nil;
    assert([[files read:key limit:100 error:&error][@"body"] isEqualToData:body]);
    assert([files write:key metadata:@"updated" body:body error:&error]);
    NSFileManager *fm = NSFileManager.defaultManager;
    NSArray *(^list)(void) = ^{return [fm contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL];};
    assert(list().count == 1);
    NSURL *file = list().firstObject;
    // Keep lengths and body intact so only the file version is wrong.
    NSMutableData *otherVersion = [NSMutableData dataWithContentsOfURL:file];
    assert(otherVersion.length > 8);
    [otherVersion replaceBytesInRange:NSMakeRange(3, 1) withBytes:"1"];
    assert([otherVersion writeToURL:file options:NSDataWritingAtomic error:&error]);
    assert(![files read:key limit:100 error:&error] && error);
    error = nil;
    // Malformed lengths, including a huge count and a manifest consuming the entire body.
    for (NSNumber *value in @[@0, @2, @65537, @(UINT32_MAX)]) {
      uint32_t header[] = {CFSwapInt32HostToBig(0x524e5732), CFSwapInt32HostToBig(value.unsignedIntValue)};
      NSMutableData *partial = [NSMutableData dataWithBytes:header length:sizeof(header)];
      [partial appendBytes:"xy" length:2];
      assert([partial writeToURL:file options:NSDataWritingAtomic error:&error]);
      assert(![files read:key limit:100 error:&error] && error);
      error = nil;
    }
    uint8_t invalid[] = {82, 78, 87, 50, 0, 0, 0, 1, 255, 120};
    NSData *badManifest = [NSData dataWithBytes:invalid length:sizeof(invalid)];
    assert([badManifest writeToURL:file options:NSDataWritingAtomic error:&error]);
    assert(![files read:key limit:100 error:&error] && error);
    error = nil;
    assert([@"bad" writeToURL:file atomically:YES encoding:NSUTF8StringEncoding error:&error]);
    assert(![files read:key limit:100 error:&error] && error);
    error = nil;
    assert([files write:key metadata:metadata body:body error:&error]);
    assert([files write:@"two" metadata:metadata body:body error:&error]);
    assert([file setResourceValue:[NSDate dateWithTimeIntervalSince1970:1] forKey:NSURLContentModificationDateKey error:&error]);
    assert([files write:@"three" metadata:metadata body:body error:&error]);
    assert(![files read:key limit:100 error:&error] && !error);
    assert(list().count == 2);
    assert([files write:@"large" metadata:metadata body:[NSMutableData dataWithLength:170] error:&error]);
    assert(list().count == 1);
    assert([files remove:@"large" error:&error]);
    assert([files remove:@"large" error:&error]);
    assert([fm removeItemAtURL:directory error:&error]);
    assert(![files read:key limit:100 error:&error] && !error);
    assert([files write:key metadata:@"from-apple" body:body error:&error]);
    puts("Apple cache tests passed, including the Java record");
  }
  return 0;
}
