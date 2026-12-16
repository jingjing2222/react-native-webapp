# react-native-webapp 사용법

[문서 목차](./README.md) · [API 레퍼런스](./api.md) · [빌드 가이드](./build.md) · [성능 측정](./results.ko.md) · [WebView 사전 생성](#빈-webview-미리-만들기)

하나의 URL을 브라우저와 React Native에서 함께 사용합니다. 서버가 일반 HTML을 보내면 그 응답을 WebView에 표시합니다. 규약에 맞는 인라인 HTML을 보내면 검증한 뒤 네이티브 메모리와 앱 캐시 디렉터리에 보관합니다.

```tsx
import WebView from 'react-native-webview';
import { createWebApp } from 'react-native-webapp';

const uri = 'https://shop.example/orders';
const app = createWebApp({
  origins: ['https://shop.example'],
  shouldHandle: (url) => url === uri,
});

export const prepare = () => app.preload(uri);

export function Orders() {
  return <WebView source={{ uri }} nativeConfig={app.nativeConfig} />;
}
```

클라이언트는 컴포넌트 바깥에서 한 번 만듭니다. 화면 이동이 예상되는 시점에 `prepare()`를 호출합니다. 바로 화면을 열어도 같은 요청을 이어 씁니다. 미리 받는 동안 웹 스크립트는 실행하지 않습니다. [설치 안내](../README.md#install-the-preview)와 [공개 데모 연결 예제](../example/App.tsx)를 참고하세요.

## 빈 WebView 미리 만들기

다음에 열 화면을 예상할 수 있고 해당 컴포넌트를 미리 마운트할 수 있다면 `app.prewarm('orders')`로 빈 WebView를 준비하세요. 문서가 필요하면 `app.preload(uri)`도 함께 호출합니다. 둘 중 어느 쪽이 먼저 끝나도 바로 화면을 열 수 있습니다.

```tsx
import { StyleSheet, View } from 'react-native';

export function prepareOrders() {
  app.prewarm('orders');
  return app.preload(uri);
}

export function OrdersLayer({ open }: { open: boolean }) {
  return (
    <View
      style={[StyleSheet.absoluteFill, !open && { opacity: 0 }]}
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
    >
      <WebView source={{ uri }} nativeConfig={app.slot('orders', open)} />
    </View>
  );
}
```

`<OrdersLayer open={open} />`을 같은 위치에 유지합니다. 사용자가 탭하면 `open`을 `true`로 바꿉니다. 대기 중에는 대상 URL을 요청하거나 페이지 코드를 실행하지 않습니다. 준비가 안 됐으면 그 자리에서 새 WebView를 만듭니다. 닫으면 사용한 뷰를 해제합니다.

Android의 `WebAppPrewarmer.prewarm(this, "orders")`와 iOS의 `RNWAWebViewPrewarmer.prewarm("orders")`도 같은 예약을 사용합니다. RN이 시작하기 전에는 Android에서 엔진 초기화를 시작할 수 있고 iOS에서는 예약을 보관합니다. 두 플랫폼 모두 실제 뷰는 React Native WebView가 해당 자리에 마운트될 때 만듭니다. 화면 진입 시에만 컴포넌트가 생기는 구조라면 문서 프리로드부터 적용하세요.

프로세스 전체에 대기 예약을 하나만 둡니다. 같은 이름으로 다시 호출하면 그 시점부터 15초 동안 유지되고, 다른 이름을 요청하면 교체됩니다. `app.cancelPrewarm('orders')`는 대기 중인 뷰만 취소합니다. 문서 다운로드는 `app.cancelPreload(uri)`로 따로 취소할 수 있습니다. [네이티브 설정과 측정 결과](./webview-warmup.md)

## RN을 시작하기 전에 미리 받기

앱이 첫 화면의 URL을 이미 알고 있다면 Android의 `MainApplication.onCreate`나 iOS의 `AppDelegate`에서 요청을 시작할 수 있습니다.

```kotlin
import com.reactnativewebapp.WebAppPreloader

// super.onCreate() 다음, loadReactNative(this) 이전
WebAppPreloader.preload("https://shop.example/orders")
```

```swift
// 브리징 헤더에 #import <RNWebApp/RNWAPreloader.h> 추가
_ = RNWAPreloader.preload("https://shop.example/orders")
```

화면에서는 위의 `<WebView>`를 그대로 사용합니다. JS에서 `prepare()`를 다시 호출할 필요가 없습니다. 기본 전송을 사용하는 네이티브와 RN 클라이언트는 같은 프로세스 안에서 URL, 네임스페이스, 공개 요청 헤더가 일치하면 한 요청을 공유합니다. 쿼리 문자열은 구분하고 `#` 뒤의 값은 화면에 표시할 때만 사용합니다.

백그라운드 전송은 두 개까지 실행합니다. 화면에서 대기 중인 URL을 열면 해당 요청을 우선 처리합니다. 취소할 때는 Android에서 `WebAppPreloader.cancel(uri)`, iOS에서 `RNWAPreloader.cancel(uri)`, JS에서 `await app.cancelPreload(uri)`를 사용합니다. 다른 곳에서도 기다리는 요청은 계속 진행합니다. JS에서 취소한 `preload()`는 `AbortError`로 거부됩니다.

네이티브 호출 직후에는 수신한 내용을 잠시 메모리에만 둡니다. 각 클라이언트가 응답 형식, 서명, 추가 검증을 확인한 뒤 재사용 가능한 인라인 문서만 파일에 저장합니다. WebView 생성은 기존처럼 호스트가 담당합니다. [설정과 측정 방법](./native-preload.md)

### 첫 화면이 얼마나 빨라지나요?

앱을 다시 실행하는 실험에서 네이티브 프리로드는 JS 프리로드보다 문서 준비 시간을 약 81~133ms 줄였습니다. 첫 표시까지 걸린 시간은 WebView 초기화와도 겹칩니다. 네 가지 조건 중 iOS 1.6Mbps에서만 일관된 단축이 관찰됐습니다. 중앙값은 627ms에서 602ms로 줄었습니다. 화면 진입 직전에 호출한 JS 프리로드와 비교한 값입니다.

서명된 파일이 이미 있는 Android 화면은 다른 다운로드 때문에 서명 검증이 늦어질 수 있습니다. 검증 스레드를 분리하고 백그라운드 전송을 두 개로 제한해 이 대기를 줄였습니다. 세 번째 프리로드가 끝나는 시각은 그만큼 늦어질 수 있습니다. [실험 조건과 전체 결과](./preload-results.md)

## 웹 빌드

저장소에서 `npm ci`, `npm pack`, `npm pack --workspaces`를 차례로 실행합니다. 앱에는 `react-native-webapp`, 웹 프로젝트에는 `@rn-webapp/unplugin`, Node 서버에는 `@rn-webapp/server`의 압축 파일을 설치합니다. 웹과 서버 패키지에는 React Native 의존성이 없습니다. 첫 화면에 필요한 코드가 한 파일에 들어오도록 엔트리를 정합니다.

```js
import webApp from '@rn-webapp/unplugin';

export default {
  plugins: [webApp.vite({ maxBrotliBytes: 100_000, brotliQuality: 6 })],
  build: {
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
};
```

일반 웹용 `index.html`과 기존 정적 파일은 그대로 두고 `index.inline.html`을 하나 더 만듭니다. 이 옵션은 해당 빌드 전체에 적용됩니다. 웹에서 코드 분할이 필요하면 첫 화면 전용 빌드를 따로 실행하세요. [서버 예제](./build.md#serve-the-two-representations)처럼 한 주소에서 두 HTML 중 하나를 반환하면 됩니다.

### 뒤에 쓸 기능만 분리하기

코드 분할을 켜고 아래 플러그인을 사용하면 첫 화면의 JS와 CSS는 HTML에 넣고 `React.lazy`나 `import()`로 여는 기능은 서버에 남깁니다. 위 예시의 `codeSplitting: false` 설정을 제거하세요.

```js
webApp.vite({
  inline: { entry: true, css: true, dynamicImports: false },
  budget: { brotli: 100_000 },
  report: true,
});
```

`webapp-report.json`에서 초기 문서의 실제 크기와 나중에 받을 파일을 확인할 수 있습니다. `npm run analyze:split`으로 예제에 상품 2,731개를 넣어 빌드했을 때 초기 HTML은 Brotli 기준 121,401바이트에서 60,913바이트로 줄었습니다. 상품 목록을 열면 59,957바이트짜리 JS를 추가로 받습니다. 이 수치는 압축한 파일 크기입니다.

지연 청크가 엔트리의 React 모듈을 참조하면 import map과 데이터 URL을 사용합니다. 대상 WebView의 지원 여부와 CSP를 확인하세요. 문서 서명은 외부 JS와 CSS에 적용되지 않습니다. 이전 HTML을 캐시한 앱과 이미 열린 화면이 계속 참조할 수 있도록 해시가 붙은 정적 파일을 유지하세요. [배포 조건과 예제](./build.md#defer-features)

## 요청과 응답

1. 등록한 HTTPS 출처의 공개 문서 GET에만 `WebApp-Format: inline-v1`을 붙입니다.
2. 응답 헤더에 표식이 없으면 일반 HTML을 표시합니다. 미리 받은 일반 응답은 캐시 정책이 허용할 때만 짧게 보관하고 한 번 전달합니다.
3. 인라인 표식이 일치하면 서명과 추가 정책을 확인하고 원래 URL로 표시합니다. 저장이 끝날 때까지 화면 표시를 기다리지 않습니다.
4. 다음 방문은 로컬 문서를 우선합니다. 재검증이 필요한 경우 같은 URL에 ETag를 보내고, 이미 실행 중인 문서는 그대로 둡니다.

## 원래 URL과 fetch

`react-native-webview`의 주소는 `source={{ uri }}`에 넣습니다. Android는 이 주소로 이동하면서 첫 문서의 응답만 교체합니다. iOS는 WKWebView에 같은 주소의 요청과 응답을 함께 넘깁니다. 로컬 파일을 읽어도 웹 페이지의 출처는 HTTPS로 유지됩니다.

예를 들어 `https://shop.example/orders?tab=open#today`를 열면 `location.href`와 `document.baseURI`에는 쿼리와 해시가 남고, `location.origin`은 `https://shop.example`입니다.

- `fetch('/api/orders')`는 같은 출처인 `https://shop.example/api/orders`로 요청합니다. 별도의 RN 브리지가 필요하지 않습니다.
- `fetch('https://api.shop.example/orders')`처럼 호스트가 다르거나 포트 또는 프로토콜이 바뀌면 API 서버의 CORS 설정이 필요합니다.
- 문서 요청에 쓰는 `WebApp-Format` 헤더는 API 요청에 붙지 않습니다. 앱의 `request` 옵션도 첫 문서에만 적용됩니다.

Android 에뮬레이터와 iOS 시뮬레이터에서 메모리와 파일로 각각 열어 확인했습니다. [테스트 절차](../test/device/README.md)

## 실행에 실패하면

기본 설정에서는 마운트 시 문서 요청이 실패하거나, 네이티브가 문서를 표시하지 못하거나, 인라인 문서가 시작 중 실패하면 **원래 URL을 일반 WebView로 한 번만 다시 엽니다.** 실패한 화면의 인라인 요청 헤더는 빼고 경로, 쿼리와 해시를 유지합니다. 일반 웹도 실패하면 WebView의 오류 처리에 맡깁니다.

빌드 플러그인은 첫 스크립트 앞에 시작 오류를 기록하는 코드를 넣습니다. 페이지 로드가 끝난 뒤 RN의 다음 프레임에서 네이티브가 실패 여부만 확인합니다. 이때까지 관찰된 처리되지 않은 예외나 Promise 거부가 있으면 해당 문서를 캐시에서 제거하고 일반 웹으로 돌아갑니다. CSP를 쓰면 최종 인라인 HTML의 모든 스크립트 해시를 허용하세요.

- 미리 받기만 실패하면 `preload`가 거부됩니다. 이때 새 WebView를 만들지 않습니다.
- `requireInline: true`를 쓰면 일반 웹으로 복구하지 않습니다. 서명이나 검증이 거부한 응답도 자동으로 우회하지 않습니다.
- 실행 이후의 오류, 처리된 예외, 무한 루프나 단순한 빈 화면은 앱에서 다뤄야 합니다. 직접 만든 HTML이나 `detectStartupErrors: false` 빌드는 시작 오류 감지 코드를 포함하지 않습니다.

## 기본 캐시 경로

같은 클라이언트는 네이티브 메모리의 문서 ID를 재사용합니다. 메모리에서 사라졌거나 앱이 다시 시작되면 Android의 `cacheDir`, iOS의 `Library/Caches` 아래에서 검증된 파일을 복원합니다. 파일이 없거나 손상되면 서버에 다시 요청합니다. OS가 이 디렉터리를 비울 수 있으므로 오프라인 실행을 보장하지 않습니다.

최초 응답의 본문과 메타데이터는 `react-native-webapp/v2/<키의 SHA-256>.rnwa`에 저장합니다. `304` 응답은 검증 후 갱신한 헤더와 저장 시각만 `.rnwa.meta`에 기록합니다. 쓰기가 끝난 뒤 교체하며 기본 한도는 64MiB와 128개입니다. 메모리 한도는 별도로 32MiB입니다. `await app.flush()`는 현재 클라이언트의 쓰기 완료를 기다리고, `await app.invalidate(uri)`는 해당 항목과 파일을 제거합니다.

RN JS는 URL, 갱신 시점과 요청 중복을 관리합니다. 네이티브는 실제 HTML을 다운로드·검증·저장·복원하고 원래 HTTPS URL로 WebView에 전달합니다. 직접 JS `request` 함수를 넘긴 경우에만 본문이 그 함수를 거칩니다.

백그라운드 갱신 중 `429`나 `5xx`를 받으면 기존 만료 시각까지 이전 문서를 사용합니다. 만료 후에도 요청이 실패하면 원래 URL로 한 번 이동합니다. `requireInline: true`이면 오류를 전달합니다. 다른 클라이언트가 이미 새 버전을 저장했다면 이전 화면의 실행 실패가 그 파일을 지우지 않습니다.

### 선택 사항인 KV 인덱스

기본 사용에는 저장소를 넘길 필요가 없습니다. 기존 KV의 삭제 정책과 연동할 때만 `storage: AsyncStorage` 또는 `storage: createMMKVStorage(mmkv)`를 사용하세요. 동기·비동기 문자열 `getItem`, `setItem`, `removeItem`을 지원합니다. KV 값은 64자 해시입니다. 새 클라이언트에서 값이 없거나 다르면 파일을 재사용하지 않습니다. KV를 지워도 기존 메모리와 파일은 별도이므로 삭제할 때는 `invalidate`를 사용하세요.

캐시 키에는 네임스페이스, 출처, 경로, 쿼리와 표현을 결정하는 요청 헤더가 들어갑니다. 프래그먼트는 라우터에만 전달합니다. 계정·채널이 달라지면 다른 네임스페이스와 클라이언트를 사용하세요. 계정 전환 시 기존 값 삭제는 호스트가 관리합니다.

## 첫 화면에 넣을 범위

작은 React 화면이라면 **Brotli 압축 후 문서 전체 100KB**를 첫 목표로 권합니다. [계산기](https://webapp.jingjing2222.com/)는 60.1KB, [측정용 첫 화면](https://webapp.jingjing2222.com/field/v1/shell/0/inline)은 65.6KB였습니다. 용량을 정할 때는 첫 방문과 업데이트를 따로 보세요.

- 첫 렌더에 필요한 React, 화면 코드, CSS와 작은 아이콘을 포함합니다. 화면 이동을 예상할 수 있으면 `preload`로 미리 받습니다.
- Android에서 외부 파일을 절반은 재사용한다고 가정한 제어 실험에서 추가 필수 JS는 약 33KB까지 포함하는 편이 유리했고, 66KB 부근에서는 차이가 작았습니다. 큰 파일을 별도 URL로 관리하면 HTML이 바뀌어도 이전 파일을 재사용할 수 있습니다.
- 큰 사진은 자리를 먼저 잡고 별도 URL로 일찍 요청합니다. 다른 화면 코드와 클릭 뒤에만 필요한 데이터는 해당 기능을 열 때 받습니다. 주문·잔액·권한처럼 개인화된 값은 항상 API에서 받습니다.

서버가 Brotli 품질 6으로 압축한다면 `webApp.vite({ maxBrotliBytes: 100_000, brotliQuality: 6 })`으로 같은 조건에서 검사하세요. `allowRemoteAsset`은 별도로 요청할 이미지와 CSS 리소스를 허용하고 선택한 이미지·폰트의 preload 링크를 유지합니다.

[첫 표시와 이미지 완료 시간, 캐시 적중률별 손익](./results.ko.md) · [빌드 크기와 전송 비용 계산식](./budget.md)

## 첫 화면 성능 확인하기

```ts
const app = createWebApp({
  origins: ['https://shop.example'],
  onPerformance({ source, preloaded, fallback, resolveMs, navigationMs, fcpMs }) {
    console.log({ source, preloaded, fallback, resolveMs, navigationMs, fcpMs });
  },
});
```

`resolveMs`는 앱에서 화면을 열기 시작한 뒤 문서를 고르는 데 걸린 시간입니다. `navigationMs`는 그 뒤 최종 로드 이벤트까지의 시간으로, 실패한 페이지를 다시 여는 시간도 포함합니다. `fcpMs`는 마지막 WebView 탐색이 시작된 시점부터 첫 콘텐츠가 표시되기까지의 시간입니다. 두 구간과 겹칠 수 있어 세 값을 모두 더하면 안 됩니다. 페인트 기록이 없으면 `null`을 전달합니다.

`preloaded`는 진행 중인 프리로드에 합류하거나 미리 준비한 문서를 처음 사용했을 때 참입니다. `fallback`은 실패 후 일반 WebView로 다시 연 경우입니다. 측정 콜백을 등록한 화면에서만 페인트 기록을 조회합니다. [세부 규칙](./api.md#performance)

## 운영할 때

- 화면별로 `app.extend({ ... })`를 만들고 해당 인스턴스의 `preload`와 `nativeConfig`를 함께 사용하세요. 기존 컴포넌트와 네이티브 props, 요청 헤더, 검증 함수를 교체할 수 있습니다.
- 공개키를 고정하면 서버 응답과 파일에서 복원한 HTML의 서명을 검사합니다. 반드시 서명된 인라인 화면만 허용할 때는 `requireInline: true`도 켭니다. 개인키는 배포 환경에만 둡니다.
- CDN에서 두 HTML이 섞이거나 분석 스크립트가 삽입되지 않게 설정합니다. 서명 후 본문이 변경되면 로더가 거부합니다.
- 로그인, 쿠키 의존 화면, 리다이렉트와 민감한 URL은 `shouldHandle`로 제외합니다. WebView 내부의 fetch는 웹의 동일 출처 정책을 따릅니다.
- 정상적으로 동작하는 일반 웹 버전과 정적 파일을 함께 배포하세요. [상세 설계와 제약](./architecture.md)을 확인하세요.
