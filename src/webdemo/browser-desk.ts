import { text, validateCoin, validateReturn, validateSale, validateSettings } from "../shared/domain";
import { defaultProfile, upgradeProfile, validateCustomValues, validateProfile } from "../shared/profile";
import {
  DEFAULT_SETTINGS, DESK_SCHEMA_VERSION, assertCoinEditable, assertEditStatusAllowed, assertNewCoinAllowed, assertReceiptStatus, assertReturnedCoinEdit,
  assertSaleDateAfterReceipt, assertSettingsChange, assertSellable, attachmentStoredName, buildSale, prepareAttachment,
  stockNumberFor
} from "../shared/desk-core";
import { Attachment, AttachmentKind, Coin, CoinRecord, DeskDocument, Profile, SaleEvent, Settings, Snapshot } from "../shared/types";
import { DeskStorage } from "./storage";

// Browser desk for the GitHub Pages demo: same DeskAPI contract and shared
// business rules as the desktop Store, with IndexedDB persistence instead of
// SQLite and browser file/blob access instead of Electron dialogs.

export class WebDesk {
  private constructor(private readonly storage: DeskStorage, private readonly document: DeskDocument) {}

  static async open(storage: DeskStorage): Promise<WebDesk> {
    const loaded = await storage.load();
    if (!loaded) {
      const fresh: DeskDocument = {
        schemaVersion: DESK_SCHEMA_VERSION, settings: { ...DEFAULT_SETTINGS }, profile: defaultProfile(), coins: [], attachments: [],
        nextCoinId: 1, nextAttachmentId: 1
      };
      await storage.save(fresh);
      return new WebDesk(storage, fresh);
    }
    if (loaded.schemaVersion === 1) {
      const migrated: DeskDocument = { ...loaded, schemaVersion: DESK_SCHEMA_VERSION, profile: defaultProfile() };
      await storage.save(migrated);
      return new WebDesk(storage, migrated);
    }
    if (loaded.schemaVersion === 2 || loaded.schemaVersion === 3 || loaded.schemaVersion === 4 || loaded.schemaVersion === 5 || loaded.schemaVersion === 6 || loaded.schemaVersion === 7) {
      const migrated: DeskDocument = { ...loaded, schemaVersion: DESK_SCHEMA_VERSION, profile: upgradeProfile(loaded.profile) };
      await storage.save(migrated);
      return new WebDesk(storage, migrated);
    }
    if (loaded.schemaVersion !== DESK_SCHEMA_VERSION) throw new Error("This database requires a newer version of Coin Dealer Desk.");
    validateProfile(loaded.profile);
    return new WebDesk(storage, loaded);
  }

  private commit(): Promise<void> {
    return this.storage.save(this.document);
  }

  private record(id: number): CoinRecord {
    const record = this.document.coins.find(candidate => candidate.id === id);
    if (!record) throw new Error("Coin not found.");
    return record;
  }

  private toCoin(record: CoinRecord): Coin {
    return { ...validateCoin(record.data), id: record.id, stockNumber: record.stockNumber,
      createdAt: record.createdAt, updatedAt: record.updatedAt, sale: record.sale ? { ...record.sale } : null,
      saleHistory: structuredClone(record.saleHistory ?? []) };
  }

  settings(): Settings {
    return validateSettings(this.document.settings);
  }

  profile(): Profile {
    return validateProfile(this.document.profile);
  }

  async saveProfile(value: unknown): Promise<Profile> {
    const profile = validateProfile(value, this.profile());
    const previous = this.document.profile;
    this.document.profile = profile;
    try { await this.commit(); } catch (error) { this.document.profile = previous; throw error; }
    return this.profile();
  }

  coin(id: number): Coin {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid stock ID.");
    return this.toCoin(this.record(id));
  }

  snapshot(): Snapshot {
    const coins = [...this.document.coins].sort((a, b) => b.id - a.id).map(record => this.toCoin(record));
    const attachments = [...this.document.attachments].sort((a, b) => a.id - b.id).map(attachment => ({ ...attachment }));
    return { settings: this.settings(), profile: this.profile(), coins, attachments, dataPath: "Browser storage (IndexedDB — this browser only)", platform: "webdemo" };
  }

  async saveSettings(value: unknown): Promise<Settings> {
    const settings = validateSettings(value);
    assertSettingsChange(this.settings(), settings, this.document.coins.length > 0);
    this.document.settings = settings;
    await this.commit();
    return settings;
  }

  async saveCoin(id: number | null, value: unknown): Promise<Coin> {
    const input = validateCoin(value);
    assertReceiptStatus(input);
    const now = new Date().toISOString();
    if (id === null) {
      input.customValues = validateCustomValues(input.customValues, this.profile());
      assertNewCoinAllowed(input);
      const newId = this.document.nextCoinId;
      const record: CoinRecord = { id: newId, stockNumber: stockNumberFor(newId), data: input, sale: null, createdAt: now, updatedAt: now };
      this.document.nextCoinId = newId + 1;
      this.document.coins.push(record);
      try {
        await this.commit();
      } catch (error) {
        this.document.coins.pop();
        this.document.nextCoinId = newId;
        throw error;
      }
      return this.toCoin(record);
    }
    const existing = this.coin(id);
    assertCoinEditable(existing);
    assertEditStatusAllowed(input);
    assertReturnedCoinEdit(existing, input);
    input.customValues = validateCustomValues(input.customValues, this.profile(), existing.customValues);
    const record = this.record(id);
    const previous = { data: record.data, updatedAt: record.updatedAt };
    record.data = input;
    record.updatedAt = now;
    try {
      await this.commit();
    } catch (error) {
      record.data = previous.data;
      record.updatedAt = previous.updatedAt;
      throw error;
    }
    return this.coin(id);
  }

  async sellCoin(id: number, value: unknown): Promise<Coin> {
    const coin = this.coin(id);
    assertSellable(coin);
    const input = validateSale(value);
    assertSaleDateAfterReceipt(coin, input);
    const sale = buildSale(input);
    const updated = validateCoin({ ...coin, status: "Sold" });
    const record = this.record(id);
    const previous = { data: record.data, sale: record.sale, updatedAt: record.updatedAt };
    record.data = updated;
    record.sale = sale;
    record.updatedAt = new Date().toISOString();
    try {
      await this.commit();
    } catch (error) {
      record.data = previous.data;
      record.sale = previous.sale;
      record.updatedAt = previous.updatedAt;
      throw error;
    }
    return this.coin(id);
  }

  async correctSale(id: number, value: unknown, reason: unknown): Promise<Coin> {
    const coin = this.coin(id);
    if (!coin.sale || coin.status !== "Sold") throw new Error("No completed sale to correct.");
    const why = text(reason, "Correction reason", true);
    const input = validateSale(value);
    assertSaleDateAfterReceipt(coin, input);
    const now = new Date().toISOString();
    const event: SaleEvent = { kind: "correction", recordedAt: now, reason: why, previous: coin.sale };
    const record = this.record(id);
    const previous = { sale: record.sale, saleHistory: record.saleHistory, updatedAt: record.updatedAt };
    record.sale = buildSale(input);
    record.saleHistory = [...(record.saleHistory ?? []), event];
    record.updatedAt = now;
    try { await this.commit(); } catch (error) { Object.assign(record, previous); throw error; }
    return this.coin(id);
  }

  async returnSale(id: number, value: unknown): Promise<Coin> {
    const coin = this.coin(id);
    if (!coin.sale || coin.status !== "Sold") throw new Error("No completed sale to return.");
    const details = validateReturn(value);
    if (details.returnedDate < coin.sale.soldDate) throw new Error("Return date cannot precede sale date.");
    const now = new Date().toISOString();
    const event: SaleEvent = { kind: "return", recordedAt: now, sale: coin.sale, details };
    const record = this.record(id);
    const previous = { data: record.data, sale: record.sale, saleHistory: record.saleHistory, updatedAt: record.updatedAt };
    record.data = validateCoin({ ...coin, status: "Received" });
    record.sale = null;
    record.saleHistory = [...(record.saleHistory ?? []), event];
    record.updatedAt = now;
    try { await this.commit(); } catch (error) { Object.assign(record, previous); throw error; }
    return this.coin(id);
  }

  attachment(id: number): Attachment {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid attachment ID.");
    const attachment = this.document.attachments.find(candidate => candidate.id === id);
    if (!attachment) throw new Error("Attachment not found.");
    return { ...attachment };
  }

  async addAttachment(coinId: number, kind: AttachmentKind, filename: string, bytes: Uint8Array): Promise<Attachment> {
    this.coin(coinId);
    const prepared = prepareAttachment(kind, filename, bytes);
    const id = this.document.nextAttachmentId;
    const storedName = attachmentStoredName(coinId, prepared.kind, prepared.ext, crypto.randomUUID());
    const originalName = filename.split(/[\\/]/).pop() || filename;
    const attachment: Attachment = { id, coinId, kind: prepared.kind, originalName, storedName, mime: prepared.mime };
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await this.storage.putBlob(storedName, new Blob([copy], { type: prepared.mime }));
    this.document.nextAttachmentId = id + 1;
    this.document.attachments.push(attachment);
    try {
      await this.commit();
    } catch (error) {
      this.document.nextAttachmentId = id;
      this.document.attachments.pop();
      await this.storage.deleteBlob(storedName);
      throw error;
    }
    return { ...attachment };
  }

  async readAttachment(id: number): Promise<Uint8Array> {
    const attachment = this.attachment(id);
    const blob = await this.storage.getBlob(attachment.storedName);
    if (!blob) throw new Error("Attachment file is missing. Restore it from a backup.");
    return new Uint8Array(await blob.arrayBuffer());
  }

  async photoDataUrl(id: number): Promise<string> {
    const attachment = this.attachment(id);
    if (!attachment.mime.startsWith("image/")) throw new Error("This attachment is not a photo.");
    const blob = await this.storage.getBlob(attachment.storedName);
    if (!blob) throw new Error("Attachment file is missing. Restore it from a backup.");
    return await blobToDataUrl(blob);
  }

  async openAttachment(id: number): Promise<void> {
    const attachment = this.attachment(id);
    const blob = await this.storage.getBlob(attachment.storedName);
    if (!blob) throw new Error("Attachment file is missing. Restore it from a backup.");
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  exportPayload(): Record<string, unknown> {
    const snapshot = this.snapshot();
    return { schema: "coin-dealer-private/v8", exportedAt: new Date().toISOString(),
      settings: snapshot.settings, profile: snapshot.profile, coins: snapshot.coins, attachments: snapshot.attachments };
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Unable to read the attachment."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}
