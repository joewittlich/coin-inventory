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
  assert.equal((await storage.load())?.schemaVersion, 8);
  assert.equal((await WebDesk.open(storage)).snapshot().coins.length, 1);
  const payload = migrated.exportPayload();
  assert.equal(payload.schema, "coin-dealer-private/v8");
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
  assert.equal((await storage.load())?.schemaVersion, 8);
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
  assert.equal((await storage.load())?.schemaVersion, 8);
});

test("webdemo upgrades a version-four profile while preserving labels and sales", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const profile = desk.profile();
  profile.builtins.find(field => field.id === "name")!.label = "Issuer";
  await desk.saveProfile(profile);
  const coin = await desk.saveCoin(null, sample());
  const sold = await desk.sellCoin(coin.id, {
    soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
    platform: "Marketplace", customerName: "", customerContact: "", notes: ""
  });

  const document = await storage.load();
  assert.ok(document);
  document.profile.builtins = document.profile.builtins.filter(field => !["grade", "provenance", "location"].includes(field.id));
  let legacy = true;
  const upgrade: DeskStorage = {
    load: async () => legacy ? { ...document, schemaVersion: 4 } : storage.load(),
    save: async value => { await storage.save(value); legacy = false; },
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.deepEqual(migrated.coin(coin.id), sold);
  assert.equal(migrated.profile().builtins.find(field => field.id === "name")?.label, "Issuer");
  for (const id of ["grade", "provenance", "location"])
    assert.equal(migrated.profile().builtins.find(field => field.id === id)?.visible, true);
});

test("webdemo upgrades version six while preserving sold records", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  const sold = await desk.sellCoin(coin.id, {
    soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
    platform: "Marketplace", customerName: "Buyer", customerContact: "", notes: ""
  });

  const legacy = await desk.saveCoin(null, sample());
  const document = await storage.load();
  assert.ok(document);
  document.coins.find(item => item.id === legacy.id)!.data.status = "Purchased";
  document.profile.builtins = document.profile.builtins.filter(field => field.id !== "desiredProfitBps");
  document.profile.builtins.push({ id: "desiredNet", label: "Desired net", visible: true });
  const upgrade: DeskStorage = {
    load: async () => ({ ...document, schemaVersion: 6 }),
    save: value => storage.save(value),
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.deepEqual(migrated.coin(coin.id), sold);
  assert.equal(migrated.coin(legacy.id).status, "Purchased");
  await assert.rejects(() => migrated.saveCoin(legacy.id, migrated.coin(legacy.id)), /receipt date/);
  assert.equal(migrated.coin(coin.id).desiredProfitBps ?? 1000, 1000);
  assert.ok(migrated.profile().builtins.some(field => field.id === "desiredProfitBps"));
  assert.equal((await storage.load())?.schemaVersion, 8);
});

test("webdemo upgrades version seven profiles without changing sale history", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  const sale = { soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
    platform: "Marketplace", customerName: "Buyer", customerContact: "Contact", notes: "Notes" };
  await desk.sellCoin(coin.id, sale);
  await desk.correctSale(coin.id, { ...sale, grossPrice: 21000 }, "Adjustment");
  const returned = await desk.returnSale(coin.id, { returnedDate: "2026-12-20", refund: 21000, feesRecovered: 0, returnCosts: 0, reason: "Return" });
  const document = await storage.load();
  assert.ok(document);
  document.profile.builtins.find(field => field.id === "name")!.label = "Issuer";
  document.profile.builtins.find(field => field.id === "location")!.visible = false;
  document.profile.builtins = document.profile.builtins.filter(field => !field.id.startsWith("sale.") && !field.id.startsWith("return."));
  const oldBuiltins = structuredClone(document.profile.builtins);
  const upgrade: DeskStorage = {
    load: async () => ({ ...document, schemaVersion: 7 }),
    save: value => storage.save(value),
    putBlob: (name, blob) => storage.putBlob(name, blob),
    getBlob: name => storage.getBlob(name),
    deleteBlob: name => storage.deleteBlob(name),
    clear: () => storage.clear()
  };
  const migrated = await WebDesk.open(upgrade);
  assert.deepEqual(migrated.coin(coin.id), returned);
  assert.deepEqual(migrated.profile().builtins.slice(0, oldBuiltins.length), oldBuiltins);
  assert.ok(migrated.profile().builtins.some(field => field.id === "sale.customerName" && field.visible));
  assert.ok(migrated.profile().builtins.some(field => field.id === "return.refund" && field.visible));
  assert.equal((await storage.load())?.schemaVersion, 8);
});
