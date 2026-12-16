import { createHash, createPublicKey, verify } from 'node:crypto';
import type { Runtime, Storage, Headers, WebAppResponse } from '../src/core/types';

export const origin = 'https://shop.example';
export const url = origin + '/orders?tab=open';
export const defaults = { origins: [origin] };
export function html(body = '첫 화면', extra: Headers = {}): WebAppResponse {
  return {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'WebApp-Format': 'inline-v1',
      ...extra,
    },
    html: body,
  };
}
export function plain(extra: Headers = {}): WebAppResponse {
  return {
    status: 200,
    headers: { 'Content-Type': 'text/html', ...extra },
    html: 'ordinary',
  };
}
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
export class Store implements Storage {
  data = new Map<string, string>();
  reads = 0;
  writes = 0;
  getItem(key: string) {
    this.reads++;
    return this.data.get(key);
  }
  setItem(key: string, value: string) {
    this.writes++;
    this.data.set(key, value);
  }
  removeItem(key: string) {
    return this.data.delete(key);
  }
}

export function fakeRuntime(
  provide: (url: string, headers: Headers) => WebAppResponse | Promise<WebAppResponse> = () =>
    html(),
) {
  let counter = 0;
  const documents = new Map<string, string>();
  const files = new Map<string, { metadata: string; body: string }>();
  const requests: { url: string; headers: Headers }[] = [];
  const displays: { tag: number; id: string; url: string; headers: Headers }[] = [];
  const runtime: Runtime = {
    async download(url, raw, _timeout, limit) {
      const headers = JSON.parse(raw);
      requests.push({ url, headers });
      const reply = await provide(url, headers);
      const document = reply.html ? await runtime.importHTML(url, reply.html, limit) : null;
      return { status: reply.status, headers: JSON.stringify(reply.headers), document };
    },
    async importHTML(_url, html, limit) {
      const size = Buffer.byteLength(html);
      if (size > limit) throw new Error('exceeds maxBytes');
      const id = String(++counter);
      documents.set(id, html);
      return { id, size, sha256: createHash('sha256').update(html).digest('hex') };
    },
    async restoreDocument(key, url, limit) {
      const file = files.get(key);
      if (!file) return null;
      return {
        metadata: file.metadata,
        document: await runtime.importHTML(url, file.body, limit),
      };
    },
    async removeDocument(key, expected) {
      if (expected && files.get(key)?.metadata !== expected) return false;
      files.delete(key);
      return true;
    },
    async persistDocument(key, id, metadata, expected) {
      if (expected && files.get(key)?.metadata !== expected) return false;
      const text = documents.get(id);
      if (!text) throw new Error('evicted');
      files.set(key, { metadata, body: text });
      return true;
    },
    async updateMetadata(key, expected, metadata) {
      const file = files.get(key);
      if (!file || file.metadata !== expected) return false;
      file.metadata = metadata;
      return true;
    },
    contains: (id) => documents.has(id),
    async display(tag, id, url, headers) {
      displays.push({ tag, id, url, headers: JSON.parse(headers) });
    },
    async startupFailed() {
      return false;
    },
    async readFCP() {
      return 42;
    },
    async verifySignature(key, payload, sig) {
      const bytes = Buffer.from(key, 'base64');
      const point = createPublicKey({
        format: 'jwk',
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: bytes.subarray(1, 33).toString('base64url'),
          y: bytes.subarray(33).toString('base64url'),
        },
      });
      return verify('sha256', Buffer.from(payload), point, Buffer.from(sig, 'base64'));
    },
  };
  return { runtime, documents, files, requests, displays };
}
