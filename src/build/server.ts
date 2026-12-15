import { createHash, createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { FORMAT, normalize, signaturePayload } from '../core/protocol';
import type { Header } from '../core/types';

export interface RouteOptions {
  /** Fixed, externally visible HTTPS URL. Never derive this from a Host header. */
  url: string;
  html: string;
  inlineHtml: string;
  privateKey?: string | KeyObject;
  requestHeader?: Header;
  responseHeader?: Header;
  maxAgeSeconds?: number;
  contentSecurityPolicy?: string;
}

function sha256(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Prepare the two representations and their validators once, outside the request path. */
export function createWebAppRoute(options: RouteOptions): (request: Request) => Response {
  const url = new URL(options.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('Expected an absolute HTTPS URL without credentials or a fragment');
  }
  const input = options.requestHeader ?? FORMAT;
  const output = options.responseHeader ?? FORMAT;
  const maxAge = options.maxAgeSeconds ?? 3600;
  if (!Number.isSafeInteger(maxAge) || maxAge < 0) throw new Error('Invalid maxAgeSeconds');

  function representation(body: string, inline: boolean) {
    if (!body) throw new Error('Expected a nonempty HTML document');
    const headers = normalize({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}, no-transform`,
      Vary: `${input.name}, Accept-Encoding`,
      ...(options.contentSecurityPolicy && {
        'Content-Security-Policy': options.contentSecurityPolicy,
      }),
      ...(inline && { [output.name]: output.value }),
    });
    const payload = signaturePayload(url.href, sha256(body), headers);
    headers.etag = `W/"${inline ? 'inline' : 'web'}-${sha256(payload)}"`;
    if (inline && options.privateKey) {
      const key =
        typeof options.privateKey === 'string'
          ? createPrivateKey(options.privateKey)
          : options.privateKey;
      if (key.type !== 'private' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
        throw new Error('Expected a P-256 private key');
      }
      headers['webapp-signature'] = sign('sha256', Buffer.from(payload), key).toString(
        'base64',
      );
    }
    return { headers, body };
  }

  const web = representation(options.html, false);
  const app = representation(options.inlineHtml, true);
  return (request) => {
    if (request.url !== url.href) return new Response(null, { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const { headers, body } = request.headers.get(input.name) === input.value ? app : web;
    const match = request.headers
      .get('if-none-match')
      ?.split(',')
      .some((raw) => {
        const tag = raw.trim();
        return tag === '*' || tag.replace(/^W\//, '') === headers.etag!.replace(/^W\//, '');
      });
    return new Response(match || request.method === 'HEAD' ? null : body, {
      status: match ? 304 : 200,
      headers,
    });
  };
}
