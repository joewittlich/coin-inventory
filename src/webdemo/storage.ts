import { DeskDocument, LegacyDeskDocument } from "../shared/types";

// Persistence boundary for the webdemo desk. The real IndexedDB adapter and the
// in-memory adapter used by tests (and as a fallback) implement this.

export interface DeskStorage {
  load(): Promise<DeskDocument | LegacyDeskDocument | null>;
  save(document: DeskDocument): Promise<void>;
  putBlob(name: string, blob: Blob): Promise<void>;
  getBlob(name: string): Promise<Blob | null>;
  deleteBlob(name: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryStorage implements DeskStorage {
  private document: DeskDocument | null = null;
  private readonly blobs = new Map<string, Blob>();

  load(): Promise<DeskDocument | null> {
    return Promise.resolve(this.document ? structuredClone(this.document) : null);
  }
  save(document: DeskDocument): Promise<void> {
    this.document = structuredClone(document);
    return Promise.resolve();
  }
  putBlob(name: string, blob: Blob): Promise<void> {
    this.blobs.set(name, blob);
    return Promise.resolve();
  }
  getBlob(name: string): Promise<Blob | null> {
    return Promise.resolve(this.blobs.get(name) ?? null);
  }
  deleteBlob(name: string): Promise<void> {
    this.blobs.delete(name);
    return Promise.resolve();
  }
  clear(): Promise<void> {
    this.document = null;
    this.blobs.clear();
    return Promise.resolve();
  }
}
