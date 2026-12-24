import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Store } from "./store";
import { sample } from "./test-fixtures";
import { SaleInput } from "./types";

const sale: SaleInput = {
  soldDate: "2026-12-15", grossPrice: 20000, platform: "Marketplace", feeBps: 1250, fixedFee: 30, otherCosts: 500,
  customerName: "Optional buyer", customerContact: "", notes: ""
};

test("IDs persist across restarts; reattribution stays in place; fees retain snapshots", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-store-"));
  let store = new Store(folder);
  try {
    const first = store.saveCoin(null, sample());
    assert.equal(first.stockNumber, "CD-0001");
    const updated = store.saveCoin(first.id, { ...sample(), name: "Corrected attribution" });
    assert.equal(updated.stockNumber, first.stockNumber);
    store.saveSettings({ currency: "USD", platform: "Other", feeBps: 2000, fixedFee: 50 });
    assert.equal(store.coin(first.id).feeBps, 1250);
    assert.throws(() => store.saveSettings({ currency: "EUR", platform: "Other", feeBps: 0, fixedFee: 0 }), /Currency cannot change/);
    assert.throws(() => store.saveCoin(null, { ...sample(), title: "" }), /required/);
    store.close(); store = new Store(folder);
    assert.equal(store.snapshot().coins.length, 1);
    assert.equal(store.saveCoin(null, sample()).stockNumber, "CD-0002");
    assert.equal(store.coin(first.id).name, "Corrected attribution");
  } finally { store.close(); rmSync(folder, { recursive: true }); }
});

test("sale validates lifecycle, stores actual fees and profit inputs, and prevents duplicates", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-sale-"));
  const store = new Store(folder);
  try {
    assert.throws(() => store.saveCoin(null, { ...sample(), status: "Sold" }), /Create inventory/);
    const coin = store.saveCoin(null, { ...sample(), status: "Purchased", receivedDate: "" });
    assert.throws(() => store.sellCoin(coin.id, sale), /receipt/);
    store.saveCoin(coin.id, sample());
    assert.throws(() => store.sellCoin(coin.id, { ...sale, soldDate: "2026-12-09" }), /precede/);
    const sold = store.sellCoin(coin.id, sale);
    assert.equal(sold.status, "Sold");
    assert.equal(sold.sale?.fee, 2530);
    assert.equal(sold.sale?.net, 16970);
    assert.equal(sold.sale?.customerName, "Optional buyer");
    assert.throws(() => store.sellCoin(coin.id, sale), /already/);
    assert.throws(() => store.saveCoin(coin.id, sample()), /locked/);
  } finally { store.close(); rmSync(folder, { recursive: true }); }
});

test("backup verifies database and managed attachments and restores to a separate data directory", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-backup-"));
  const store = new Store(path.join(folder, "live"));
  try {
    const coin = store.saveCoin(null, sample());
    const pdf = path.join(folder, "invoice.pdf");
    writeFileSync(pdf, "%PDF-1.4\nInvoice sample\n%%EOF");
    const attachment = store.addAttachment(coin.id, "invoice", pdf);
    assert.equal(readFileSync(store.attachmentPath(attachment.id), "utf8"), readFileSync(pdf, "utf8"));
    assert.throws(() => store.addAttachment(coin.id, "obverse", pdf), /Photos must/);
    const fake = path.join(folder, "fake.png"); writeFileSync(fake, "not an image");
    assert.throws(() => store.addAttachment(coin.id, "obverse", fake), /contents/);
    assert.throws(() => store.backup(store.dataPath), /outside/);
    const backup = store.backup(folder);
    const restored = new Store(backup);
    try {
      assert.equal(restored.coin(coin.id).stockNumber, coin.stockNumber);
      assert.equal(restored.snapshot().attachments.length, 1);
      assert.equal(readFileSync(restored.attachmentPath(attachment.id), "utf8"), readFileSync(pdf, "utf8"));
    } finally { restored.close(); }
    rmSync(store.attachmentPath(attachment.id));
    assert.throws(() => store.backup(folder), /missing/);
  } finally { store.close(); rmSync(folder, { recursive: true }); }
});
