import { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Attachment, AttachmentKind, Coin, Profile, SaleEvent, Settings, Snapshot } from "../shared/types";
import { text, validateCoin, validateReturn, validateSale, validateSettings } from "../shared/domain";
import { defaultProfile, upgradeProfile, validateCustomValues, validateProfile } from "../shared/profile";
import {
  DEFAULT_SETTINGS, assertCoinEditable, assertEditStatusAllowed, assertNewCoinAllowed, assertReceiptStatus, assertReturnedCoinEdit, assertSaleDateAfterReceipt,
  assertSettingsChange, assertSellable, attachmentStoredName, buildSale, prepareAttachment, resolveAttachmentKind,
  stockNumberFor
} from "../shared/desk-core";

interface CoinRow extends Record<string, SQLOutputValue> { id: number; stock_number: string; data: string; created_at: string; updated_at: string; sale: string | null }
interface AttachmentRow extends Record<string, SQLOutputValue> { id: number; coin_id: number; kind: AttachmentKind; original_name: string; stored_name: string; mime: string }

export class Store {
  private db: DatabaseSync;
  readonly databasePath: string;
  readonly attachmentsPath: string;

  constructor(readonly dataPath: string) {
    mkdirSync(dataPath, { recursive: true });
    this.attachmentsPath = path.join(dataPath, "attachments");
    mkdirSync(this.attachmentsPath, { recursive: true });
    this.databasePath = path.join(dataPath, "dealer.sqlite");
    this.db = new DatabaseSync(this.databasePath);
    try {
      this.db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;");
      const version = this.db.prepare("PRAGMA user_version").get()?.user_version;
      if (version !== 0 && version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6 && version !== 7 && version !== 8) throw new Error("This database requires a newer version of Coin Dealer Desk.");
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS coins (
            id INTEGER PRIMARY KEY AUTOINCREMENT, stock_number TEXT UNIQUE,
            data TEXT NOT NULL, sale TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT, coin_id INTEGER NOT NULL REFERENCES coins(id),
            kind TEXT NOT NULL, original_name TEXT NOT NULL, stored_name TEXT UNIQUE NOT NULL, mime TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS sale_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, coin_id INTEGER NOT NULL REFERENCES coins(id), data TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS sale_events_coin_id_id ON sale_events(coin_id, id);
        `);
        this.db.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES(1,?)").run(JSON.stringify(DEFAULT_SETTINGS));
        if (version === 0 || version === 1) {
          this.db.exec("CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)");
          this.db.prepare("INSERT OR IGNORE INTO profile(id,data) VALUES(1,?)").run(JSON.stringify(defaultProfile()));
        }
        if (version === 2 || version === 3 || version === 4 || version === 5 || version === 6 || version === 7) {
          const row = this.db.prepare("SELECT data FROM profile WHERE id=1").get();
          if (!row || typeof row.data !== "string") throw new Error("Profile is missing.");
          this.db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(upgradeProfile(JSON.parse(row.data))));
        }
        this.db.exec("PRAGMA user_version=8; COMMIT;");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
      this.verify();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void { this.db.close(); }

  private verify(): void {
    if (this.db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("Database integrity check failed. Restore a verified backup.");
    this.settings();
    this.profile();
  }

  private hasStock(): boolean {
    return Boolean(this.db.prepare("SELECT id FROM coins LIMIT 1").get());
  }

  settings(): Settings {
    const row = this.db.prepare("SELECT data FROM settings WHERE id=1").get();
    if (!row || typeof row.data !== "string") throw new Error("Settings are missing.");
    return validateSettings(JSON.parse(row.data));
  }

  saveSettings(value: unknown): Settings {
    const settings = validateSettings(value);
    assertSettingsChange(this.settings(), settings, this.hasStock());
    this.db.prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(settings));
    return settings;
  }

  profile(): Profile {
    const row = this.db.prepare("SELECT data FROM profile WHERE id=1").get();
    if (!row || typeof row.data !== "string") throw new Error("Profile is missing.");
    return validateProfile(JSON.parse(row.data));
  }

  saveProfile(value: unknown): Profile {
    const profile = validateProfile(value, this.profile());
    this.db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(profile));
    return profile;
  }

  private decode(row: CoinRow): Coin {
    const saleHistory = this.db.prepare("SELECT data FROM sale_events WHERE coin_id=? ORDER BY id").all(row.id)
      .map(event => JSON.parse(String(event.data)) as SaleEvent);
    return { ...validateCoin(JSON.parse(row.data)), id: row.id, stockNumber: row.stock_number,
      createdAt: row.created_at, updatedAt: row.updated_at, sale: row.sale ? JSON.parse(row.sale) : null, saleHistory };
  }

  coin(id: number): Coin {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid stock ID.");
    const row = this.db.prepare("SELECT * FROM coins WHERE id=?").get(id) as CoinRow | undefined;
    if (!row) throw new Error("Coin not found.");
    return this.decode(row);
  }

  snapshot(): Snapshot {
    const coins = (this.db.prepare("SELECT * FROM coins ORDER BY id DESC").all() as CoinRow[]).map(r => this.decode(r));
    const attachments = (this.db.prepare("SELECT * FROM attachments ORDER BY id").all() as AttachmentRow[]).map(r => this.decodeAttachment(r));
    return { settings: this.settings(), profile: this.profile(), coins, attachments, dataPath: this.dataPath, platform: "desktop" };
  }

  saveCoin(id: number | null, value: unknown): Coin {
    const input = validateCoin(value);
    assertReceiptStatus(input);
    const now = new Date().toISOString();
    if (id === null) {
      input.customValues = validateCustomValues(input.customValues, this.profile());
      assertNewCoinAllowed(input);
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = this.db.prepare("INSERT INTO coins(data,created_at,updated_at) VALUES(?,?,?)").run(JSON.stringify(input), now, now);
        id = Number(result.lastInsertRowid);
        const stockNumber = stockNumberFor(id);
        this.db.prepare("UPDATE coins SET stock_number=? WHERE id=?").run(stockNumber, id);
        const saved = this.coin(id);
        this.db.exec("COMMIT");
        return saved;
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
    const existing = this.coin(id);
    assertCoinEditable(existing);
    assertEditStatusAllowed(input);
    assertReturnedCoinEdit(existing, input);
    input.customValues = validateCustomValues(input.customValues, this.profile(), existing.customValues);
    this.db.prepare("UPDATE coins SET data=?,updated_at=? WHERE id=?").run(JSON.stringify(input), now, id);
    return this.coin(id);
  }

  sellCoin(id: number, value: unknown): Coin {
    const coin = this.coin(id);
    assertSellable(coin);
    const input = validateSale(value);
    assertSaleDateAfterReceipt(coin, input);
    const sale = buildSale(input);
    const updated = validateCoin({ ...coin, status: "Sold" });
    this.db.prepare("UPDATE coins SET data=?,sale=?,updated_at=? WHERE id=? AND sale IS NULL").run(
      JSON.stringify(updated), JSON.stringify(sale), new Date().toISOString(), id);
    return this.coin(id);
  }

  correctSale(id: number, value: unknown, reason: unknown): Coin {
    const coin = this.coin(id);
    if (!coin.sale || coin.status !== "Sold") throw new Error("No completed sale to correct.");
    const why = text(reason, "Correction reason", true);
    const input = validateSale(value);
    assertSaleDateAfterReceipt(coin, input);
    const now = new Date().toISOString();
    const event: SaleEvent = { kind: "correction", recordedAt: now, reason: why, previous: coin.sale };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO sale_events(coin_id,data) VALUES(?,?)").run(id, JSON.stringify(event));
      this.db.prepare("UPDATE coins SET sale=?,updated_at=? WHERE id=?").run(JSON.stringify(buildSale(input)), now, id);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return this.coin(id);
  }

  returnSale(id: number, value: unknown): Coin {
    const coin = this.coin(id);
    if (!coin.sale || coin.status !== "Sold") throw new Error("No completed sale to return.");
    const details = validateReturn(value);
    if (details.returnedDate < coin.sale.soldDate) throw new Error("Return date cannot precede sale date.");
    const now = new Date().toISOString();
    const event: SaleEvent = { kind: "return", recordedAt: now, sale: coin.sale, details };
    const updated = validateCoin({ ...coin, status: "Received" });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO sale_events(coin_id,data) VALUES(?,?)").run(id, JSON.stringify(event));
      this.db.prepare("UPDATE coins SET data=?,sale=NULL,updated_at=? WHERE id=?").run(JSON.stringify(updated), now, id);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return this.coin(id);
  }

  private decodeAttachment(r: AttachmentRow): Attachment {
    return { id: r.id, coinId: r.coin_id, kind: r.kind, originalName: r.original_name, storedName: r.stored_name, mime: r.mime };
  }

  attachment(id: number): Attachment {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid attachment ID.");
    const row = this.db.prepare("SELECT * FROM attachments WHERE id=?").get(id) as AttachmentRow | undefined;
    if (!row) throw new Error("Attachment not found.");
    return this.decodeAttachment(row);
  }

  attachmentPath(id: number): string {
    const attachment = this.attachment(id);
    if (path.basename(attachment.storedName) !== attachment.storedName) throw new Error("Invalid stored attachment path.");
    const file = path.join(this.attachmentsPath, attachment.storedName);
    if (!existsSync(file)) throw new Error("Attachment file is missing. Restore it from a backup.");
    return file;
  }

  addAttachment(coinId: number, kind: AttachmentKind, source: string): Attachment {
    this.coin(coinId);
    resolveAttachmentKind(kind);
    const info = statSync(source);
    if (!info.isFile()) throw new Error("Choose a nonempty file of at most 20 MB.");
    const bytes = readFileSync(source);
    const prepared = prepareAttachment(kind, source, bytes);
    const storedName = attachmentStoredName(coinId, prepared.kind, prepared.ext, randomUUID());
    const target = path.join(this.attachmentsPath, storedName);
    writeFileSync(target, bytes);
    try {
      const result = this.db.prepare("INSERT INTO attachments(coin_id,kind,original_name,stored_name,mime) VALUES(?,?,?,?,?)").run(
        coinId, prepared.kind, path.basename(source), storedName, prepared.mime);
      return this.attachment(Number(result.lastInsertRowid));
    } catch (error) {
      rmSync(target);
      throw error;
    }
  }

  backup(parent: string): string {
    const resolved = path.resolve(parent);
    const relative = path.relative(this.dataPath, resolved);
    if (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
      throw new Error("Choose a backup location outside the app data folder.");
    const folder = path.join(resolved, `CoinDealerDesk-backup-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`);
    mkdirSync(folder);
    try {
      this.verify();
      // Synchronous IPC serializes writes; rollback-journal mode leaves a complete database file.
      copyFileSync(this.databasePath, path.join(folder, "dealer.sqlite"));
      cpSync(this.attachmentsPath, path.join(folder, "attachments"), { recursive: true });
      const check = new DatabaseSync(path.join(folder, "dealer.sqlite"), { readOnly: true });
      try {
        if (check.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("Backup integrity check failed.");
        for (const attachment of this.snapshot().attachments) {
          const original = this.attachmentPath(attachment.id);
          const copied = path.join(folder, "attachments", attachment.storedName);
          if (!readFileSync(original).equals(readFileSync(copied))) throw new Error("Backup attachment verification failed.");
        }
      } finally { check.close(); }
      writeFileSync(path.join(folder, "backup.json"), JSON.stringify({ schema: "coin-dealer-backup/v1", createdAt: new Date().toISOString(), currency: this.settings().currency }, null, 2));
      return folder;
    } catch (error) {
      rmSync(folder, { recursive: true });
      throw error;
    }
  }
}
