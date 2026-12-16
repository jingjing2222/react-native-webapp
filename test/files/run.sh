#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
javac -encoding UTF-8 -d "$tmp" android/src/main/java/com/reactnativewebapp/DocumentFiles.java \
  android/src/main/java/com/reactnativewebapp/WarmupSlot.java test/files/WarmupSlotTest.java \
  android/src/main/java/com/reactnativewebapp/DownloadQueue.java test/files/DownloadQueueTest.java \
  android/src/main/java/com/reactnativewebapp/DocumentType.java test/files/DocumentFilesTest.java
java -ea -cp "$tmp" com.reactnativewebapp.DownloadQueueTest
java -ea -cp "$tmp" com.reactnativewebapp.WarmupSlotTest
java -ea -cp "$tmp" com.reactnativewebapp.DocumentFilesTest "$tmp/cache"
if [ "$(uname -s)" = Darwin ]; then
  xcrun clang -fobjc-arc -fmodules -Wall -Werror -framework Foundation -Iios \
    ios/RNWAWebViewPrewarmer.m test/files/WebViewPrewarmerTest.m -o "$tmp/view-test"
  "$tmp/view-test"
  xcrun clang -fobjc-arc -fmodules -Wall -Werror -framework Foundation -Iios \
    ios/RNWAPreloader.m test/files/PreloaderTest.m -o "$tmp/preload-test"
  "$tmp/preload-test"
  xcrun clang -fobjc-arc -fmodules -Wall -Werror -framework Foundation -Iios \
    ios/RNWADocumentFiles.m ios/RNWADownload.m test/files/DocumentFilesTest.m -o "$tmp/ios-test"
  "$tmp/ios-test" "$tmp/cache"
  xcrun clang -fobjc-arc -fmodules -Wall -Werror -framework Foundation -Iios \
    ios/RNWADocumentStore.m test/files/DocumentStoreTest.m -o "$tmp/store-test"
  "$tmp/store-test"
  java -ea -cp "$tmp" com.reactnativewebapp.DocumentFilesTest "$tmp/cache" cross
fi
