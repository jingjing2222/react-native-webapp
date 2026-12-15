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
import { createLoader, RequestError } from './core/loader';
import { FORMAT, replayHeaders } from './core/protocol';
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
type Event = { nativeEvent: { url?: string }; persist?(): void };
type HostProps = {
  source?: Source;
  newSource?: Source;
  incognito?: boolean;
  basicAuthCredential?: unknown;
  onLoadingStart?: (event: Event) => void;
  onLoadingProgress?: (event: Event) => void;
  onLoadingFinish?: (event: Event) => void;
  onLoadingError?: (event: Event) => void;
  onRenderProcessGone?: (event: Event) => void;
  onContentProcessDidTerminate?: (event: Event) => void;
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

// Keep source headers supplied by the caller, even on the legacy host. Never
// carry an inline negotiation header into the ordinary browser request.
function browserSource(source: Source, marker: string): Source {
  const headers = source.headers;
  if (!headers) return source;
  const keep = (key: string) => key.toLowerCase() !== marker;
  return {
    ...source,
    headers: Array.isArray(headers)
      ? headers.filter(({ name }) => keep(name))
      : Object.fromEntries(Object.entries(headers).filter(([name]) => keep(name))),
  };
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
  const marker = (options.requestHeader ?? FORMAT).name.toLowerCase();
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
    const latest = useRef(hostProps);
    const initial = useRef<{ id: string; checking: boolean } | null>(null);
    const retired = useRef(false);
    useLayoutEffect(() => {
      latest.current = hostProps;
    });

    function direct() {
      if (retired.current) return;
      retired.current = true;
      initial.current = null;
      setPassthrough(true);
    }

    function fail(error: unknown, retry: boolean) {
      if (retired.current) return;
      initial.current = null;
      if (retry && !options.requireInline) direct();
      else
        latest.current.onLoadingError?.(
          loadError(target.displayURL, bindings.tag(view.current), error),
        );
    }

    function failedStartup(error: Error) {
      const attempt = initial.current;
      if (!attempt || retired.current) return;
      loader.emit({ type: 'error', phase: 'display', error });
      void loader.discard(target, attempt.id);
      fail(error, true);
    }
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
      retired.current = false;
      let phase: 'load' | 'display' = 'load';
      async function mount() {
        const result = await loader.acquire(target, 'mount');
        if (!current) return;
        if (result.kind === 'passthrough') {
          direct();
          return;
        }
        phase = 'display';
        const tag = bindings.tag(view.current);
        if (tag == null) throw new Error('The WebView host must forward its native ref');
        if (result.kind === 'inline')
          initial.current = { id: result.document.id, checking: false };
        await runtime.display(
          tag,
          result.document.id,
          target.displayURL,
          replayHeaders(result.headers),
        );
      }
      void mount().catch((error: unknown) => {
        if (!current || retired.current) return;
        if (phase === 'display') loader.emit({ type: 'error', phase, error });
        fail(error, phase === 'display' || error instanceof RequestError);
      });
      return () => {
        current = false;
        retired.current = true;
        initial.current = null;
      };
    }, []);

    const { source, newSource, ...rest } = hostProps;
    if (passthrough) {
      // A fresh host avoids the WebView's same-URL navigation suppression.
      // There are no SDK retry handlers on this browser navigation.
      return (
        <Host
          key="web"
          {...rest}
          ref={ref}
          {...(source && { source: browserSource(source, marker) })}
          {...(newSource && { newSource: browserSource(newSource, marker) })}
        />
      );
    }

    const matches = (url?: string) => url === target.displayURL || url === target.url;
    const filter = (callback?: (event: Event) => void) => (event: Event) => {
      const url = event.nativeEvent.url;
      if (retired.current || !url || url === 'about:blank') return;
      callback?.(event);
    };
    const finish = (event: Event) => {
      const attempt = initial.current;
      if (!attempt || !matches(event.nativeEvent.url)) {
        hostProps.onLoadingFinish?.(event);
        return;
      }
      if (attempt.checking) return;
      attempt.checking = true;
      event.persist?.();
      // WebKit can deliver didFinish before the entry's unhandledrejection task.
      // Let that task run before the one-time probe. Painting is independent.
      requestAnimationFrame(async () => {
        if (initial.current !== attempt || retired.current) return;
        const tag = bindings.tag(view.current);
        const failed =
          tag != null &&
          (await runtime.startupFailed(tag, target.displayURL).catch(() => false));
        if (initial.current !== attempt || retired.current) return;
        if (failed) failedStartup(new Error('The inline entry script failed during startup'));
        else {
          initial.current = null;
          latest.current.onLoadingFinish?.(event);
        }
      });
    };
    const processGone = (callback?: (event: Event) => void) => (event: Event) => {
      if (retired.current) return;
      if (initial.current && !options.requireInline) {
        failedStartup(new Error('The WebView process stopped during startup'));
      } else {
        initial.current = null;
        callback?.(event);
      }
    };
    return (
      <Host
        {...rest}
        ref={ref}
        onLoadingStart={filter((event) => {
          if (initial.current?.checking || !matches(event.nativeEvent.url))
            initial.current = null;
          hostProps.onLoadingStart?.(event);
        })}
        onLoadingProgress={filter(hostProps.onLoadingProgress)}
        onLoadingFinish={filter(finish)}
        onLoadingError={filter((event) => {
          if (initial.current && matches(event.nativeEvent.url) && !options.requireInline)
            failedStartup(new Error('The initial inline navigation failed'));
          else {
            initial.current = null;
            hostProps.onLoadingError?.(event);
          }
        })}
        onRenderProcessGone={processGone(hostProps.onRenderProcessGone)}
        onContentProcessDidTerminate={processGone(hostProps.onContentProcessDidTerminate)}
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
