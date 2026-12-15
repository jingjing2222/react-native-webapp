import React, {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ForwardedRef,
} from 'react';
import type { WebViewProps } from 'react-native-webview';
import { createLoader } from './core/loader';
import { replayHeaders } from './core/protocol';
import type { Headers, LoaderOptions, Runtime, Target, URLParser } from './core/types';

export type NativeConfig = NonNullable<WebViewProps['nativeConfig']>;
export interface WebAppOptions extends LoaderOptions {
  /** Decorate an existing native component, props and view manager. */
  nativeConfig?: NativeConfig;
}

export interface WebApp {
  readonly nativeConfig: NativeConfig;
  preload: ReturnType<typeof createLoader>['preload'];
  invalidate: ReturnType<typeof createLoader>['invalidate'];
  /** Wait for outstanding storage writes. Rendering never waits for this. */
  flush(): Promise<void>;
  /** Create an independent client with inherited defaults. */
  extend(overrides: Partial<WebAppOptions>): WebApp;
}

// Only the fields which the adapter inspects. Forward the rest untouched,
// including native events and props added by future react-native-webview versions.
type Source = {
  uri?: string;
  html?: string;
  method?: string;
  body?: string;
  headers?: Headers | { name: string; value: string }[];
};
type Event = { nativeEvent: { url?: string } };
type HostProps = {
  source?: Source;
  newSource?: Source;
  incognito?: boolean;
  basicAuthCredential?: unknown;
  onLoadingStart?: (event: Event) => void;
  onLoadingProgress?: (event: Event) => void;
  onLoadingFinish?: (event: Event) => void;
  onLoadingError?: (event: Event) => void;
  [key: string]: unknown;
};

export interface Bindings {
  runtime: Runtime;
  parse: URLParser;
  host: ComponentType<HostProps>;
  tag(instance: unknown): number | null;
}

function getTarget(props: HostProps, loader: ReturnType<typeof createLoader>) {
  const source = props.newSource ?? props.source;
  if (
    !source?.uri ||
    source.html !== undefined ||
    source.body !== undefined ||
    (source.method ?? 'GET').toUpperCase() !== 'GET' ||
    props.incognito ||
    props.basicAuthCredential
  )
    return null;
  const headers = Array.isArray(source.headers)
    ? Object.fromEntries(source.headers.map(({ name, value }) => [name, value]))
    : source.headers;
  return loader.target(source.uri, headers);
}

function loadError(url: string, tag: number | null, error: unknown) {
  let prevented = false;
  return {
    nativeEvent: {
      url,
      target: tag,
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      domain: 'RNWebApp',
      code: -1,
      description: error instanceof Error ? error.message : 'Web app load failed',
    },
    persist() {},
    preventDefault() {
      prevented = true;
    },
    isDefaultPrevented: () => prevented,
  };
}

function merge(base: WebAppOptions, overrides: Partial<WebAppOptions>): WebAppOptions {
  return {
    ...base,
    ...overrides,
    headers: { ...base.headers, ...overrides.headers },
    nativeConfig: {
      ...base.nativeConfig,
      ...overrides.nativeConfig,
      props: { ...base.nativeConfig?.props, ...overrides.nativeConfig?.props },
    },
  };
}

export function bindWebApp(options: WebAppOptions, bindings: Bindings): WebApp {
  const { runtime, parse } = bindings;
  const loader = createLoader(options, runtime, parse);
  const Host = (options.nativeConfig?.component ?? bindings.host) as ComponentType<HostProps>;

  function Document({
    target,
    forwarded,
    hostProps,
  }: {
    target: Target;
    forwarded: ForwardedRef<unknown>;
    hostProps: HostProps;
  }) {
    const [passthrough, setPassthrough] = useState(false);
    const view = useRef<unknown>(null);
    const onError = useRef(hostProps.onLoadingError);
    useLayoutEffect(() => {
      onError.current = hostProps.onLoadingError;
    });
    const ref = useCallback(
      (node: unknown) => {
        view.current = node;
        if (typeof forwarded === 'function') forwarded(node);
        else if (forwarded) forwarded.current = node;
      },
      [forwarded],
    );

    // The parent keys this component by the canonical request and display URL.
    // Re-rendering the public WebView must not trigger another navigation.
    useLayoutEffect(() => {
      let current = true;
      let phase: 'load' | 'display' = 'load';
      async function mount() {
        const result = await loader.acquire(target, 'mount');
        if (!current) return;
        if (result.kind === 'passthrough') {
          setPassthrough(true);
          return;
        }
        phase = 'display';
        const tag = bindings.tag(view.current);
        if (tag == null) throw new Error('The WebView host must forward its native ref');
        await runtime.display(
          tag,
          result.document.id,
          target.displayURL,
          replayHeaders(result.headers),
        );
      }
      void mount().catch((error: unknown) => {
        if (!current) return;
        if (phase === 'display') loader.emit({ type: 'error', phase, error });
        onError.current?.(loadError(target.displayURL, bindings.tag(view.current), error));
      });
      return () => {
        current = false;
      };
    }, []);

    // Withhold the initial URI until classification. Android may emit an
    // about:blank event both while mounting and when retiring the previous view.
    const filter = (callback: ((event: Event) => void) | undefined) => (event: Event) => {
      const url = event.nativeEvent.url;
      if (!url || url === 'about:blank') return;
      callback?.(event);
    };
    const { source, newSource, ...rest } = hostProps;
    return (
      <Host
        {...rest}
        ref={ref}
        {...(passthrough && { source, newSource })}
        onLoadingStart={filter(hostProps.onLoadingStart)}
        onLoadingProgress={filter(hostProps.onLoadingProgress)}
        onLoadingFinish={filter(hostProps.onLoadingFinish)}
        onLoadingError={filter(hostProps.onLoadingError)}
      />
    );
  }

  const Adapter = forwardRef<unknown, HostProps>((props, ref) => {
    const target = getTarget(props, loader);
    if (!target) return <Host {...props} ref={ref} />;
    return (
      <Document
        key={JSON.stringify([target.key, target.displayURL])}
        target={target}
        forwarded={ref}
        hostProps={props}
      />
    );
  });
  Adapter.displayName = 'WebAppNativeConfig';
  return {
    nativeConfig: {
      ...options.nativeConfig,
      // WebView types restrict component to the host itself. At runtime it is
      // a normal React element with a forwarded ref to that exact host.
      component: Adapter as unknown as NonNullable<NativeConfig['component']>,
    },
    preload: loader.preload,
    invalidate: loader.invalidate,
    flush: loader.flush,
    extend: (overrides) => bindWebApp(merge(options, overrides), bindings),
  };
}
