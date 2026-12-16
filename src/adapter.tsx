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
import { measureLoad, type WebAppPerformance } from './core/performance';
import { FORMAT, replayHeaders } from './core/protocol';
import type { Headers, LoaderOptions, Runtime, Target, URLParser } from './core/types';
import { slotKey, slotName, useWarmSlot, type Slot, type Standby } from './slot';

export type NativeConfig = NonNullable<WebViewProps['nativeConfig']>;
export interface WebAppOptions extends LoaderOptions {
  /** Observe the initial mount, including any browser recovery, without delaying onLoad. */
  onPerformance?: (sample: WebAppPerformance) => void;
  /** Decorate an existing native component, props and view manager. */
  nativeConfig?: NativeConfig;
}

export interface WebApp {
  readonly nativeConfig: NativeConfig;
  /** Request a blank host in a mounted slot. Does not request a document. */
  prewarm(name: string): boolean;
  cancelPrewarm(name: string): boolean;
  /** Mount this WebView empty on demand and activate it in the same React position. */
  slot(name: string, active: boolean): NativeConfig;
  preload: ReturnType<typeof createLoader>['preload'];
  cancelPreload: ReturnType<typeof createLoader>['cancelPreload'];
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
  rnwaSlot?: Slot;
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

  type DocumentProps = {
    target: Target;
    forwarded: ForwardedRef<unknown>;
    hostProps: HostProps;
  };

  function Document({
    target,
    forwarded,
    hostProps,
    standby,
  }: DocumentProps & { standby?: Standby | null }) {
    const active = !standby;
    const [passthrough, setPassthrough] = useState(false);
    const view = useRef<unknown>(null);
    const latest = useRef(hostProps);
    const initial = useRef<{ id: string; checking: boolean } | null>(null);
    const measurement = useRef<ReturnType<typeof measureLoad> | null>(null);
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
      if (retry && !options.requireInline) {
        measurement.current?.retry();
        direct();
      } else {
        measurement.current?.complete('error', null, target.displayURL);
        latest.current.onLoadingError?.(
          loadError(target.displayURL, bindings.tag(view.current), error),
        );
      }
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
      if (!active) return;
      let current = true;
      retired.current = false;
      if (options.onPerformance)
        measurement.current = measureLoad(target.url, runtime, options.onPerformance);
      let phase: 'load' | 'display' = 'load';
      async function mount() {
        const result = await loader.acquire(target, 'mount');
        if (!current) return;
        measurement.current?.resolved(result);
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
        measurement.current?.cancel();
        measurement.current = null;
        initial.current = null;
      };
    }, [active]);

    const { source, newSource, ...rest } = hostProps;
    if (standby) {
      // Keep the requested message bridge ready before Android's first navigation.
      // Do not expose a ref, caller scripts or event handlers on the blank host.
      for (const key of Object.keys(rest)) {
        if (/^on[A-Z]|^injectedJavaScript/.test(key)) delete rest[key];
      }
      return (
        <Host
          {...rest}
          onRenderProcessGone={standby.discard}
          onContentProcessDidTerminate={standby.discard}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[rest.style, { opacity: 0 }]}
        />
      );
    }
    const matches = (url?: string) => url === target.displayURL || url === target.url;
    const measuredFinish = (event: Event, end?: number) => {
      if (matches(event.nativeEvent.url))
        measurement.current?.complete(
          'loaded',
          bindings.tag(view.current),
          target.displayURL,
          end,
        );
    };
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
          {...(options.onPerformance && {
            onLoadingStart(event: Event) {
              if (event.nativeEvent.url && event.nativeEvent.url !== 'about:blank')
                measurement.current?.navigationStarted(matches(event.nativeEvent.url));
              hostProps.onLoadingStart?.(event);
            },
            onLoadingFinish(event: Event) {
              measuredFinish(event);
              hostProps.onLoadingFinish?.(event);
            },
            onLoadingError(event: Event) {
              measurement.current?.complete('error', null, target.displayURL);
              hostProps.onLoadingError?.(event);
            },
          })}
        />
      );
    }

    const filter = (callback?: (event: Event) => void) => (event: Event) => {
      const url = event.nativeEvent.url;
      if (retired.current || !url || url === 'about:blank') return;
      callback?.(event);
    };
    const finish = (event: Event) => {
      const attempt = initial.current;
      if (!attempt || !matches(event.nativeEvent.url)) {
        measuredFinish(event);
        hostProps.onLoadingFinish?.(event);
        return;
      }
      if (attempt.checking) return;
      const end = measurement.current ? performance.now() : undefined;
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
          measuredFinish(event, end);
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
        measurement.current?.complete('error', null, target.displayURL);
        callback?.(event);
      }
    };
    return (
      <Host
        {...rest}
        ref={ref}
        onLoadingStart={filter((event) => {
          measurement.current?.navigationStarted(matches(event.nativeEvent.url));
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
            measurement.current?.complete('error', null, target.displayURL);
            hostProps.onLoadingError?.(event);
          }
        })}
        onRenderProcessGone={processGone(hostProps.onRenderProcessGone)}
        onContentProcessDidTerminate={processGone(hostProps.onContentProcessDidTerminate)}
      />
    );
  }

  function SlotDocument({ slot, ...document }: DocumentProps & { slot: Slot }) {
    const standby = useWarmSlot(runtime, slot);
    if (!slot.active && !standby) return null;
    return <Document {...document} standby={standby} />;
  }

  const Adapter = forwardRef<unknown, HostProps>((input, ref) => {
    const { rnwaSlot, ...props }: HostProps = input;
    const target = getTarget(props, loader);
    if (!target) return rnwaSlot && !rnwaSlot.active ? null : <Host {...props} ref={ref} />;
    if (rnwaSlot)
      return (
        <SlotDocument
          key={slotKey(rnwaSlot.name, target, props)}
          slot={rnwaSlot}
          target={target}
          forwarded={ref}
          hostProps={props}
        />
      );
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
  const nativeConfig: NativeConfig = {
    ...options.nativeConfig,
    // WebView types restrict component to the host itself. At runtime it is
    // a normal React element with a forwarded ref to that exact host.
    component: Adapter as unknown as NonNullable<NativeConfig['component']>,
  };
  return {
    nativeConfig,
    prewarm(name) {
      const key = slotName(name);
      return runtime.prewarmView?.(key) ?? false;
    },
    cancelPrewarm(name) {
      const key = slotName(name);
      return runtime.cancelViewWarmup?.(key) ?? false;
    },
    slot(name, active) {
      if (typeof active !== 'boolean')
        throw new Error('A WebView slot needs an active flag.');
      return {
        ...nativeConfig,
        props: { ...nativeConfig.props, rnwaSlot: { name: slotName(name), active } },
      };
    },
    preload: loader.preload,
    cancelPreload: loader.cancelPreload,
    invalidate: loader.invalidate,
    flush: loader.flush,
    extend: (overrides) => bindWebApp(merge(options, overrides), bindings),
  };
}
