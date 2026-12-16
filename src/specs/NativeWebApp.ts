import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

type Document = {
  id: string;
  sha256: string;
  size: number;
};

type SavedDocument = {
  metadata: string;
  document: Document;
};

type Reply = {
  status: number;
  headers: string;
  document: Document | null;
  receivedAt?: number;
  preloaded?: boolean;
};

export interface Spec extends TurboModule {
  readonly onWarmupChanged: CodegenTypes.EventEmitter<string>;
  prewarmView(slot: string): boolean;
  cancelViewWarmup(slot: string): boolean;
  claimViewWarmup(slot: string, token: string): boolean;
  releaseViewWarmup(token: string): boolean;
  startDownload(
    url: string,
    headers: string,
    timeoutMs: number,
    maxBytes: number,
    cacheNamespace: string,
    token: string,
    background: boolean,
    acceptPreload: boolean,
  ): Promise<Reply>;
  promoteDownload(token: string): void;
  cancelDownload(token: string): void;
  reconcilePreload(
    url: string,
    headers: string,
    cacheNamespace: string,
    storedAt: number,
    documentId: string,
    responseHeaders: string,
    expiresAt: number,
  ): number;
  discardPreload(url: string, headers: string, cacheNamespace: string): Promise<boolean>;
  download(url: string, headers: string, timeoutMs: number, maxBytes: number): Promise<Reply>;
  importHTML(url: string, html: string, maxBytes: number): Promise<Document>;
  restoreDocument(key: string, url: string, maxBytes: number): Promise<SavedDocument | null>;
  persistDocument(
    key: string,
    id: string,
    metadata: string,
    expected: string,
  ): Promise<boolean>;
  updateMetadata(key: string, expected: string, metadata: string): Promise<boolean>;
  removeDocument(key: string, expected: string): Promise<boolean>;
  contains(id: string): boolean;
  verifySignature(key: string, payload: string, signature: string): Promise<boolean>;
  display(tag: number, id: string, url: string, headers: string): Promise<void>;
  startupFailed(tag: number, url: string): Promise<boolean>;
  readFCP(tag: number, url: string): Promise<number>;
}

export default TurboModuleRegistry.get<Spec>('RNWebApp');
