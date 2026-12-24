import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Store } from "./store";
import { sample } from "../shared/test-fixtures";
import { ContractDesk, ContractHarness, runDeskContract } from "../shared/desk-contract";

function desktopHarness(): ContractHarness {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-contract-"));
  let store = new Store(folder);
  let uploads = 0;

  const wrap = (current: Store): ContractDesk => ({
    coin: id => current.coin(id),
    snapshot: () => current.snapshot(),
    saveCoin: (id, input) => current.saveCoin(id, input),
    sellCoin: (id, input) => current.sellCoin(id, input),
    saveSettings: value => current.saveSettings(value),
    addAttachment: (coinId, kind, filename, bytes) => {
      const uploadDir = path.join(folder, "uploads", String(++uploads));
      mkdirSync(uploadDir, { recursive: true });
      const source = path.join(uploadDir, path.basename(filename));
      writeFileSync(source, bytes);
      return current.addAttachment(coinId, kind, source);
    },
    readAttachment: id => readFileSync(current.attachmentPath(id))
  });

  const build = (): ContractHarness => ({
    desk: wrap(store),
    reopen() { store.close(); store = new Store(folder); return build(); },
    cleanup() { try { store.close(); } catch { /* already closed */ } rmSync(folder, { recursive: true, force: true }); }
  });
  return build();
}

// Same behavioural contract the webdemo WebDesk must also pass.
runDeskContract("desktop Store", desktopHarness, "desktop", { dataPathIncludes: "dealer-contract-" });

test("desktop backup verifies database and managed attachments and restores to a separate data directory", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-backup-"));
  const store = new Store(path.join(folder, "live"));
  try {
    const coin = store.saveCoin(null, sample());
    const pdf = path.join(folder, "invoice.pdf");
    writeFileSync(pdf, "%PDF-1.4\nInvoice sample\n%%EOF");
    const attachment = store.addAttachment(coin.id, "invoice", pdf);
    assert.equal(readFileSync(store.attachmentPath(attachment.id), "utf8"), readFileSync(pdf, "utf8"));
    const fake = path.join(folder, "fake.png"); writeFileSync(fake, "not an image");
    assert.throws(() => store.addAttachment(coin.id, "obverse", fake), /contents/);
    assert.throws(() => store.addAttachment(coin.id, "obverse", pdf), /Photos must/);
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
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});
