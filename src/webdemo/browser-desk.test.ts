import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "../shared/test-fixtures";
import { ContractHarness, runDeskContract } from "../shared/desk-contract";
import { WebDesk } from "./browser-desk";
import { DeskStorage, MemoryStorage } from "./storage";

function webdemoHarnessFactory(): () => Promise<ContractHarness> {
  const storage = new MemoryStorage();
  const build = async (): Promise<ContractHarness> => {
    const desk = await WebDesk.open(storage);
    return {
      desk,
      reopen: () => build(),
      cleanup: async () => { await storage.clear(); }
    };
  };
  return build;
}

// Same behavioural contract the desktop SQLite Store runs.
runDeskContract("webdemo WebDesk", webdemoHarnessFactory(), "webdemo", { dataPathIncludes: "IndexedDB" });

test("webdemo WebDesk: missing attachment blob fails read with a clear message", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3]);
  const attachment = await desk.addAttachment(coin.id, "obverse", "photo.png", png);
  await storage.deleteBlob(attachment.storedName);
  await assert.rejects(() => desk.readAttachment(attachment.id), /missing/);
});

test("webdemo upgrades a version-one document and persists the new profile", async () => {
  const storage = new MemoryStorage();
  const first = await WebDesk.open(storage);
  await first.saveCoin(null, sample());
  const document = await storage.load();
  assert.ok(document);
  const { profile: _profile, schemaVersion: _version, ...data } = document;
  let legacy = true;
  const upgrade: DeskStorage = {
    load: async () => legacy ? { ...data, schemaVersion: 1 } : storage.load(),
    save: async value => { await storage.save(value); legacy = false; },
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.equal(migrated.coin(1).name, "Crispus");
  assert.equal(migrated.profile().ticketTemplate, null);
  assert.equal((await storage.load())?.schemaVersion, 4);
  assert.equal((await WebDesk.open(storage)).snapshot().coins.length, 1);
  const payload = migrated.exportPayload();
  assert.equal(payload.schema, "coin-dealer-private/v4");
  assert.deepEqual(payload.profile, migrated.profile());
});

test("webdemo upgrades a version-two profile without changing its ticket", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const profile = desk.profile(); profile.ticketTemplate = "Legacy {{name}}";
  await desk.saveProfile(profile);
  await desk.saveCoin(null, sample());
  const document = await storage.load();
  assert.ok(document);
  delete document.profile.ticketLayout;
  let legacy = true;
  const upgrade: DeskStorage = {
    load: async () => legacy ? { ...document, schemaVersion: 2 } : storage.load(),
    save: async value => { await storage.save(value); legacy = false; },
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.equal(migrated.profile().ticketTemplate, "Legacy {{name}}");
  assert.equal(migrated.profile().ticketLayout, null);
  assert.equal(migrated.coin(1).stockNumber, "CD-0001");
  assert.equal((await storage.load())?.schemaVersion, 4);
});

test("webdemo upgrades version three without changing historical sales", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  const sold = await desk.sellCoin(coin.id, {
    soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
    platform: "Marketplace", customerName: "", customerContact: "", notes: ""
  });
  const document = await storage.load();
  assert.ok(document);
  let legacy = true;
  const upgrade: DeskStorage = {
    load: async () => legacy ? { ...document, schemaVersion: 3 } : storage.load(),
    save: async value => { await storage.save(value); legacy = false; },
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.deepEqual(migrated.coin(coin.id), sold);
  assert.equal((await storage.load())?.schemaVersion, 4);
});
