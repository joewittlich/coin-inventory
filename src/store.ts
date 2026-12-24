import { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Attachment, AttachmentKind, Coin, Settings, Snapshot } from "./types";
import { feeFor, validateCoin, validateSale, validateSettings } from "./domain";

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
    this.db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;");
    const version = this.db.prepare("PRAGMA user_version").get()?.user_version;
    if (version !== 0 && version !== 1) throw new Error("This database requires a newer version of Coin Dealer Desk.");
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
      PRAGMA user_version=1;
    `);
    this.db.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES(1,?)").run(JSON.stringify({
      currency: "USD", platform: "Direct sale", feeBps: 0, fixedFee: 0
    }));
    this.verify();
  }

  close(): void { this.db.close(); }

  private verify(): void {
    if (this.db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok") throw new Error("Database integrity check failed. Restore a verified backup.");
    this.settings();
  }

  settings(): Settings {
    const row = this.db.prepare("SELECT data FROM settings WHERE id=1").get();
    if (!row || typeof row.data !== "string") throw new Error("Settings are missing.");
    return validateSettings(JSON.parse(row.data));
  }

  saveSettings(value: unknown): Settings {
    const settings = validateSettings(value);
    if (settings.currency !== this.settings().currency && this.db.prepare("SELECT id FROM coins LIMIT 1").get())
      throw new Error("Currency cannot change after stock is entered. Version one does not convert currencies.");
    this.db.prepare("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(settings));
    return settings;
  }

  private decode(row: CoinRow): Coin {
    return { ...validateCoin(JSON.parse(row.data)), id: row.id, stockNumber: row.stock_number,
      createdAt: row.created_at, updatedAt: row.updated_at, sale: row.sale ? JSON.parse(row.sale) : null };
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
    return { settings: this.settings(), coins, attachments, dataPath: this.dataPath };
  }

  saveCoin(id: number | null, value: unknown): Coin {
    const input = validateCoin(value);
    const now = new Date().toISOString();
    if (id === null) {
      if (input.status === "Sold") throw new Error("Create inventory first, then record a sale.");
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = this.db.prepare("INSERT INTO coins(data,created_at,updated_at) VALUES(?,?,?)").run(JSON.stringify(input), now, now);
        id = Number(result.lastInsertRowid);
        const stockNumber = `CD-${String(id).padStart(4, "0")}`;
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
    if (existing.status === "Sold") throw new Error("Sold records are locked to preserve the recorded sale.");
    if (input.status === "Sold") throw new Error("Use Record sale to sell a coin.");
    this.db.prepare("UPDATE coins SET data=?,updated_at=? WHERE id=?").run(JSON.stringify(input), now, id);
    return this.coin(id);
  }

  sellCoin(id: number, value: unknown): Coin {
    const coin = this.coin(id);
    if (coin.sale || coin.status === "Sold") throw new Error("This coin has already been sold.");
    if (coin.status === "Purchased") throw new Error("Record receipt of the coin before selling it.");
    const input = validateSale(value);
    if (input.soldDate < coin.receivedDate) throw new Error("Sale date cannot precede receipt date.");
    const fee = feeFor(input.grossPrice, input.feeBps, input.fixedFee);
    const sale = { ...input, fee, net: input.grossPrice - fee - input.otherCosts };
    const updated = validateCoin({ ...coin, status: "Sold" });
    this.db.prepare("UPDATE coins SET data=?,sale=?,updated_at=? WHERE id=? AND sale IS NULL").run(
      JSON.stringify(updated), JSON.stringify(sale), new Date().toISOString(), id);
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
    if (!["obverse", "reverse", "invoice", "other"].includes(kind)) throw new Error("Invalid attachment kind.");
    const info = statSync(source);
    if (!info.isFile() || info.size > 20 * 1024 * 1024 || info.size === 0) throw new Error("Choose a nonempty file of at most 20 MB.");
    const ext = path.extname(source).toLowerCase();
    const mime = ({ ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf" } as Record<string, string>)[ext];
    if (!mime || ((kind === "obverse" || kind === "reverse") && mime === "application/pdf"))
      throw new Error("Photos must be JPEG, PNG, or WebP. Invoices / other files may also be PDF.");
    const bytes = readFileSync(source);
    const valid = mime === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
      mime === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
      mime === "image/webp" ? bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP" :
      bytes.subarray(0, 5).toString() === "%PDF-";
    if (!valid) throw new Error("File contents do not match the selected image / PDF extension.");
    const storedName = `${coinId}-${kind}-${randomUUID()}${ext}`;
    const target = path.join(this.attachmentsPath, storedName);
    copyFileSync(source, target);
    try {
      const result = this.db.prepare("INSERT INTO attachments(coin_id,kind,original_name,stored_name,mime) VALUES(?,?,?,?,?)").run(
        coinId, kind, path.basename(source), storedName, mime);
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
