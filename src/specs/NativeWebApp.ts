import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

type Document = {
  id: string;
  sha256: string;
  size: number;
};

type Reply = {
  status: number;
  headers: string;
  document: Document | null;
};

export interface Spec extends TurboModule {
  download(url: string, headers: string, timeoutMs: number, maxBytes: number): Promise<Reply>;
  importHTML(url: string, html: string, maxBytes: number): Promise<Document>;
  readHTML(id: string): Promise<string>;
  contains(id: string): boolean;
  verifySignature(key: string, payload: string, signature: string): Promise<boolean>;
  display(tag: number, id: string, url: string, headers: string): Promise<void>;
}

export default TurboModuleRegistry.get<Spec>('RNWebApp');
