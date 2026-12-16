import type { Header, Headers, LoaderOptions, Target, URLParser } from './types';

export const FORMAT: Header = { name: 'WebApp-Format', value: 'inline-v1' };

const forbidden =
  /^(?:authorization|proxy-.*|cookie2?|set-cookie|host|connection|content-length|content-encoding|transfer-encoding|upgrade|te|trailer|expect|range|if-.*|sec-.*|origin|referer|accept-encoding|x-http-method-override)$/i;

export function normalize(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Invalid headers');
  const out: Record<string, string> = Object.create(null);
  for (const [name, value] of Object.entries(input)) {
    if (
      !/^[!#$%&'*+.^_|~a-zA-Z0-9-]+$/.test(name) ||
      typeof value !== 'string' ||
      /[\r\n\0]/.test(value) ||
      name.toLowerCase() === '__proto__'
    ) {
      throw new Error('Invalid HTTP header');
    }
    out[name.toLowerCase()] = value.trim();
  }
  return out;
}

function publicHeaders(input: Headers) {
  const headers = normalize(input);
  for (const name of Object.keys(headers)) {
    if (forbidden.test(name) || /[^\x20-\x7e]/.test(headers[name]!)) {
      throw new Error('Only public representation headers are supported');
    }
  }
  return headers;
}

function integer(n: number, name: string, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`Invalid ${name}`);
  return n;
}

export function configure(options: LoaderOptions, parse: URLParser) {
  const origins = new Set(
    options.origins.map((raw) => {
      const url = new parse(raw);
      if (
        url.protocol !== 'https:' ||
        url.href !== url.origin + '/' ||
        !url.hostname ||
        /[^\x00-\x7f]/.test(url.hostname)
      ) {
        throw new Error('Expected an HTTPS origin without a path');
      }
      return url.origin;
    }),
  );
  if (origins.size === 0) throw new Error('Configure at least one HTTPS origin');
  const request = options.requestHeader ?? FORMAT;
  const response = options.responseHeader ?? FORMAT;
  if (!request.value.trim() || !response.value.trim())
    throw new Error('Expected a nonempty format marker');
  const marker = publicHeaders({ [request.name]: request.value });
  publicHeaders({ [response.name]: response.value });
  const defaults = publicHeaders(options.headers ?? {});
  const responseName = response.name.toLowerCase();
  const responseValue = response.value.trim();
  const namespace = options.namespace ?? 'default';
  const maxBytes = integer(
    options.maxBytes ?? 4 * 1024 * 1024,
    'maxBytes',
    1,
    16 * 1024 * 1024,
  );
  const timeoutMs = integer(options.timeoutMs ?? 10000, 'timeoutMs', 1, 120000);
  const maxEntries = integer(options.maxEntries ?? 8, 'maxEntries', 1, 256);
  const staleTimeMs = integer(options.staleTimeMs ?? 60000, 'staleTimeMs');
  const maxAgeMs = integer(options.maxAgeMs ?? 86400000, 'maxAgeMs');
  const preloadTimeMs = integer(options.preloadTimeMs ?? 15000, 'preloadTimeMs');
  if (!namespace.trim()) throw new Error('Expected a nonempty namespace');
  if (options.publicKey !== undefined && !/^[A-Za-z0-9+/]{87}=$/.test(options.publicKey)) {
    throw new Error('Expected a base64 P-256 public point');
  }

  function target(raw: string, extra: Headers = {}): Target | null {
    let url;
    let added;
    try {
      url = new parse(raw);
      added = publicHeaders(extra);
    } catch {
      return null;
    }
    if (url.username || url.password || !origins.has(url.origin) || url.protocol !== 'https:')
      return null;
    const displayURL = url.href;
    const canonical = displayURL.split('#', 1)[0]!;
    if (options.shouldHandle && !options.shouldHandle(canonical)) return null;
    const headers = Object.freeze({ ...defaults, ...added, ...marker });
    const variant = Object.keys(headers)
      .sort()
      .map((k) => [k, headers[k]]);
    const key =
      'rnwa:v2:' +
      JSON.stringify([
        namespace,
        canonical,
        variant,
        responseName,
        responseValue,
        options.publicKey ?? null,
        !!options.storage,
      ]);
    return { url: canonical, displayURL, key, headers };
  }
  return {
    ...options,
    namespace,
    target,
    responseName,
    responseValue,
    maxBytes,
    timeoutMs,
    maxEntries,
    staleTimeMs,
    maxAgeMs,
    preloadTimeMs,
  };
}

export type Config = ReturnType<typeof configure>;

export function isHTML(headers: Headers) {
  const [type, ...parameters] = (headers['content-type'] ?? '').toLowerCase().split(';');
  if (
    type?.trim() !== 'text/html' ||
    headers['content-disposition']?.toLowerCase().includes('attachment')
  )
    return false;
  return parameters.every((parameter) => {
    const [name, value, ...rest] = parameter.split('=');
    if (name?.trim() !== 'charset') return true;
    return !rest.length && (value?.trim() === 'utf-8' || value?.trim() === '"utf-8"');
  });
}

/** Cache only representations whose varying request fields are captured in our key. */
export function lifetime(headers: Headers, target: Target, max: number, storedAt: number) {
  const cc = headers['cache-control']?.toLowerCase() ?? '';
  const vary =
    headers.vary
      ?.toLowerCase()
      .split(',')
      .map((field) => field.trim()) ?? [];
  if (
    /(?:^|,)\s*(?:private|no-store|no-cache)(?:\s*[,=]|$)/.test(cc) ||
    headers['set-cookie'] !== undefined ||
    headers['set-cookie2'] !== undefined ||
    vary.some((field) => field !== 'accept-encoding' && !Object.hasOwn(target.headers, field))
  )
    return 0;
  const seconds = /(?:^|,)\s*max-age\s*=\s*"?(\d+)"?(?:\s*,|$)/.exec(cc)?.[1];
  const age = Number(headers.age ?? 0) * 1000;
  if (!Number.isFinite(age) || age < 0) return 0;
  if (seconds !== undefined) return Math.max(0, Math.min(max, Number(seconds) * 1000 - age));
  if (cc.includes('max-age')) return 0;
  if (headers.expires) {
    const delta =
      Date.parse(headers.expires) - (headers.date ? Date.parse(headers.date) : storedAt);
    return Number.isFinite(delta) ? Math.max(0, Math.min(max, delta - age)) : 0;
  }
  return max;
}

export function replayHeaders(headers: Headers): string {
  // The native body is decoded UTF-8. Do not replay wire framing, cookies or redirects.
  const allowed = [
    'content-type',
    'content-language',
    'content-security-policy',
    'content-security-policy-report-only',
    'referrer-policy',
    'permissions-policy',
    'cross-origin-opener-policy',
    'cross-origin-embedder-policy',
    'cross-origin-resource-policy',
    'x-content-type-options',
    'x-frame-options',
    'cache-control',
  ];
  return JSON.stringify(
    Object.fromEntries(allowed.filter((k) => headers[k] != null).map((k) => [k, headers[k]])),
  );
}

export function signaturePayload(url: string, digest: string, headers: Headers): string {
  return ['react-native-webapp/v1', url, digest, replayHeaders(headers)].join('\n');
}
