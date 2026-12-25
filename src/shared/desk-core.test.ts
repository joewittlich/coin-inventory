import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "./test-fixtures";
import { SaleInput } from "./types";
import {
  assertAttachmentContents, assertAttachmentSize, assertCoinEditable, assertEditStatusAllowed, assertNewCoinAllowed,
  assertSaleDateAfterReceipt, assertSellable, assertSettingsChange, attachmentMime, attachmentStoredName, buildSale,
  prepareAttachment, resolveAttachmentKind, stockNumberFor
} from "./desk-core";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const WEBP = new TextEncoder().encode("RIFFxxxxWEBPVP8 ");
const PDF = new TextEncoder().encode("%PDF-1.4\nInvoice sample\n%%EOF");

test("stock numbers are formatted as CD-0001 from the record id", () => {
  assert.equal(stockNumberFor(1), "CD-0001");
  assert.equal(stockNumberFor(42), "CD-0042");
  assert.equal(stockNumberFor(10000), "CD-10000");
});

test("stock lifecycle rules reject create-as-Sold, edit-when-Sold, edit-to-Sold and unsellable coins", () => {
  assert.throws(() => assertNewCoinAllowed({ status: "Sold" }), /Create inventory/);
  assert.doesNotThrow(() => assertNewCoinAllowed({ status: "Purchased" }));
  assert.throws(() => assertCoinEditable({ status: "Sold" }), /locked/);
  assert.doesNotThrow(() => assertCoinEditable({ status: "Received" }));
  assert.throws(() => assertEditStatusAllowed({ status: "Sold" }), /Use Record sale/);
  assert.throws(() => assertSellable({ sale: null, status: "Purchased" }), /receipt/);
  assert.throws(() => assertSellable({ sale: null, status: "Sold" }), /already/);
  const sold = buildSale({ ...saleInput() });
  assert.throws(() => assertSellable({ sale: sold, status: "Received" }), /already/);
  assert.throws(() => assertSellable({ sale: null, status: "Received" }), /purchase costs/);
  assert.doesNotThrow(() => assertSellable({ ...sample(), sale: null, status: "Received" }));
});

function saleInput(): SaleInput {
  return { soldDate: "2026-12-15", grossPrice: 20000, platform: "Marketplace", feeBps: 1250, fixedFee: 30, otherCosts: 500, customerName: "", customerContact: "", notes: "" };
}

test("sale computation and date rule", () => {
  const sale = buildSale(saleInput());
  assert.equal(sale.fee, 2530);
  assert.equal(sale.net, 16970);
  assert.throws(() => assertSaleDateAfterReceipt({ receivedDate: "2026-12-10", saleHistory: [] }, { soldDate: "2026-12-09" }), /precede/);
  assert.doesNotThrow(() => assertSaleDateAfterReceipt({ receivedDate: "2026-12-10", saleHistory: [] }, { soldDate: "2026-12-10" }));
});

test("currency may change only while the desk has no stock", () => {
  const usd = { currency: "USD", platform: "Direct", feeBps: 0, fixedFee: 0 };
  const eur = { currency: "EUR", platform: "Direct", feeBps: 0, fixedFee: 0 };
  assert.throws(() => assertSettingsChange(usd, eur, true), /Currency cannot change/);
  assert.doesNotThrow(() => assertSettingsChange(usd, eur, false));
  assert.doesNotThrow(() => assertSettingsChange(usd, { ...usd, platform: "Other", feeBps: 500 }, true));
});

test("attachment rules: kind, size, extension allowed per kind, and magic bytes", () => {
  assert.equal(resolveAttachmentKind("invoice"), "invoice");
  assert.throws(() => resolveAttachmentKind("bogus"), /Invalid attachment kind/);
  assert.throws(() => attachmentMime("obverse", "invoice.pdf"), /Photos must/);
  assert.equal(attachmentMime("invoice", "invoice.pdf").mime, "application/pdf");
  assert.equal(attachmentMime("other", "photo.WEBP").mime, "image/webp");
  assert.throws(() => attachmentMime("invoice", "notes.txt"), /Photos must/);
  assert.throws(() => assertAttachmentSize(new Uint8Array(0)), /nonempty file/);
  assert.throws(() => assertAttachmentSize(new Uint8Array(20 * 1024 * 1024 + 1)), /20 MB/);
  assert.throws(() => assertAttachmentContents("image/png", new TextEncoder().encode("not an image")), /contents/);
  assert.doesNotThrow(() => assertAttachmentContents("image/png", PNG));
  assert.doesNotThrow(() => assertAttachmentContents("image/jpeg", JPEG));
  assert.doesNotThrow(() => assertAttachmentContents("image/webp", WEBP));
  assert.doesNotThrow(() => assertAttachmentContents("application/pdf", PDF));
  assert.equal(prepareAttachment("obverse", "photo.png", PNG).mime, "image/png");
  assert.equal(prepareAttachment("invoice", "invoice.pdf", PDF).ext, ".pdf");
  assert.equal(attachmentStoredName(3, "obverse", ".png", "uuid"), "3-obverse-uuid.png");
  assert.equal(sample().feeBps, 1250);
});
