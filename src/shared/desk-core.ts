import { feeFor } from "./domain";
import { ATTACHMENT_KINDS, AttachmentKind, Coin, CoinInput, Sale, SaleInput, Settings } from "./types";

// Single source of the desk's business rules. The desktop SQLite store and the
// webdemo IndexedDB desk both delegate here so product and demo cannot drift.

export const DESK_SCHEMA_VERSION = 4 as const;
export const DEFAULT_SETTINGS: Settings = { currency: "USD", platform: "Direct sale", feeBps: 0, fixedFee: 0 };
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

const ATTACHMENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf"
};
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function stockNumberFor(id: number): string {
  return `CD-${String(id).padStart(4, "0")}`;
}

export function assertNewCoinAllowed(input: Pick<CoinInput, "status">): void {
  if (input.status === "Sold") throw new Error("Create inventory first, then record a sale.");
}

export function assertCoinEditable(existing: Pick<Coin, "status">): void {
  if (existing.status === "Sold") throw new Error("Sold records are locked to preserve the recorded sale.");
}

export function assertEditStatusAllowed(input: Pick<CoinInput, "status">): void {
  if (input.status === "Sold") throw new Error("Use Record sale to sell a coin.");
}

export function assertSellable(coin: Pick<Coin, "sale" | "status">): void {
  if (coin.sale || coin.status === "Sold") throw new Error("This coin has already been sold.");
  if (coin.status === "Purchased") throw new Error("Record receipt of the coin before selling it.");
}

export function assertSaleDateAfterReceipt(coin: Pick<Coin, "receivedDate">, sale: Pick<SaleInput, "soldDate">): void {
  if (sale.soldDate < coin.receivedDate) throw new Error("Sale date cannot precede receipt date.");
}

export function buildSale(input: SaleInput): Sale {
  const fee = feeFor(input.grossPrice, input.feeBps, input.fixedFee, input.processingBps, input.buyerShipping, input.buyerTax);
  return { ...input, fee, net: input.grossPrice - fee - input.otherCosts };
}

export function assertSettingsChange(current: Settings, next: Settings, hasStock: boolean): void {
  if (next.currency !== current.currency && hasStock)
    throw new Error("Currency cannot change after stock is entered. Version one does not convert currencies.");
}

export function resolveAttachmentKind(kind: unknown): AttachmentKind {
  if (typeof kind !== "string" || !(ATTACHMENT_KINDS as readonly string[]).includes(kind))
    throw new Error("Invalid attachment kind.");
  return kind as AttachmentKind;
}

function extensionOf(filename: string): string {
  const base = filename.replace(/\\/g, "/").split("/").pop() ?? filename;
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

export function attachmentMime(kind: AttachmentKind, filename: string): { ext: string; mime: string } {
  const ext = extensionOf(filename);
  const mime = ATTACHMENT_TYPES[ext];
  if (!mime || ((kind === "obverse" || kind === "reverse") && mime === "application/pdf"))
    throw new Error("Photos must be JPEG, PNG, or WebP. Invoices / other files may also be PDF.");
  return { ext, mime };
}

export function assertAttachmentSize(bytes: Uint8Array): void {
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES)
    throw new Error("Choose a nonempty file of at most 20 MB.");
}

export function assertAttachmentContents(mime: string, bytes: Uint8Array): void {
  const ascii = (start: number, end: number) => String.fromCharCode(...Array.from(bytes.subarray(start, end)));
  const valid = mime === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : mime === "image/png" ? bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
    : mime === "image/webp" ? ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP"
    : ascii(0, 5) === "%PDF-";
  if (!valid) throw new Error("File contents do not match the selected image / PDF extension.");
}

export function prepareAttachment(kind: unknown, filename: string, bytes: Uint8Array): { kind: AttachmentKind; ext: string; mime: string } {
  const resolved = resolveAttachmentKind(kind);
  assertAttachmentSize(bytes);
  const { ext, mime } = attachmentMime(resolved, filename);
  assertAttachmentContents(mime, bytes);
  return { kind: resolved, ext, mime };
}

export function attachmentStoredName(coinId: number, kind: AttachmentKind, ext: string, unique: string): string {
  return `${coinId}-${kind}-${unique}${ext}`;
}
