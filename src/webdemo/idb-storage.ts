import { DeskDocument, LegacyDeskDocument } from "../shared/types";
import { DeskStorage } from "./storage";

const DB_NAME = "coin-dealer-desk";
const DB_VERSION = 1;
const DOC_KEY = "doc";

export class IdbStorage implements DeskStorage {
  private constructor(private readonly db: IDBDatabase) {}

  static open(): Promise<IdbStorage> {
    return new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("desk")) db.createObjectStore("desk");
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      request.onsuccess = () => resolve(new IdbStorage(request.result));
      request.onerror = () => reject(request.error ?? new Error("IndexedDB is unavailable."));
      request.onblocked = () => reject(new Error("IndexedDB is blocked by another tab."));
    });
  }

  private run<T>(storeName: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
    });
  }

  async load(): Promise<DeskDocument | LegacyDeskDocument | null> {
    const doc = await this.run<DeskDocument | LegacyDeskDocument | undefined>("desk", "readonly", store => store.get(DOC_KEY));
    return doc ?? null;
  }
  async save(document: DeskDocument): Promise<void> {
    await this.run("desk", "readwrite", store => store.put(document, DOC_KEY));
  }
  async putBlob(name: string, blob: Blob): Promise<void> {
    await this.run("blobs", "readwrite", store => store.put(blob, name));
  }
  async getBlob(name: string): Promise<Blob | null> {
    const blob = await this.run<Blob | undefined>("blobs", "readonly", store => store.get(name));
    return blob ?? null;
  }
  async deleteBlob(name: string): Promise<void> {
    await this.run("blobs", "readwrite", store => store.delete(name));
  }
  async clear(): Promise<void> {
    await this.run("desk", "readwrite", store => store.clear());
    await this.run("blobs", "readwrite", store => store.clear());
  }
}
