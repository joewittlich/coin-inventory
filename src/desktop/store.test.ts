import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { Store } from "./store";
import { sample } from "../shared/test-fixtures";
import { ContractDesk, ContractHarness, runDeskContract } from "../shared/desk-contract";
import { defaultTicketLayout } from "../shared/ticket-layout";

function desktopHarness(): ContractHarness {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-contract-"));
  let store = new Store(folder);
  let uploads = 0;

  const wrap = (current: Store): ContractDesk => ({
    coin: id => current.coin(id),
    snapshot: () => current.snapshot(),
    saveCoin: (id, input) => current.saveCoin(id, input),
    sellCoin: (id, input) => current.sellCoin(id, input),
    correctSale: (id, input, reason) => current.correctSale(id, input, reason),
    returnSale: (id, input) => current.returnSale(id, input),
    saveSettings: value => current.saveSettings(value),
    saveProfile: value => current.saveProfile(value),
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
    const profile = store.profile();
    const fieldId = "custom-55555555-5555-4555-8555-555555555555";
    profile.customFields.push({ id: fieldId, label: "Collection", type: "text", visible: true, public: true, options: [] });
    profile.ticketTemplate = `Coin: {{name}} / {{${fieldId}}}`;
    profile.ticketLayout = defaultTicketLayout();
    profile.ticketLayout.graphics.push({ id: "graphic-11111111-1111-4111-8111-111111111111", name: "logo.png",
      dataUrl: "data:image/png;base64,iVBORw0KGgo=" });
    store.saveProfile(profile);
    const coin = store.saveCoin(null, { ...sample(), customValues: { [fieldId]: "Cabinet A" } });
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
      assert.deepEqual(restored.profile(), profile);
      assert.equal(restored.coin(coin.id).customValues?.[fieldId], "Cabinet A");
      assert.equal(restored.snapshot().attachments.length, 1);
      assert.equal(readFileSync(restored.attachmentPath(attachment.id), "utf8"), readFileSync(pdf, "utf8"));
    } finally { restored.close(); }
    rmSync(store.attachmentPath(attachment.id));
    assert.throws(() => store.backup(folder), /missing/);
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades a version-two profile without changing its existing ticket", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v2-"));
  let store = new Store(folder);
  try {
    const profile = store.profile(); profile.ticketTemplate = "Legacy {{name}}";
    store.saveProfile(profile);
    const coin = store.saveCoin(null, sample());
    store.close();
    const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try {
      delete profile.ticketLayout;
      db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(profile));
      db.exec("PRAGMA user_version=2;");
    } finally { db.close(); }
    store = new Store(folder);
    assert.equal(store.profile().ticketTemplate, "Legacy {{name}}");
    assert.equal(store.profile().ticketLayout, null);
    assert.equal(store.coin(coin.id).stockNumber, coin.stockNumber);
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades version three without changing historical sales", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v3-"));
  let store = new Store(folder);
  try {
    const coin = store.saveCoin(null, sample());
    const sold = store.sellCoin(coin.id, {
      soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
      platform: "Marketplace", customerName: "", customerContact: "", notes: ""
    });
    store.close();
    const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try { db.exec("PRAGMA user_version=3;"); } finally { db.close(); }
    store = new Store(folder);
    assert.deepEqual(store.coin(coin.id), sold);
    const check = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try { assert.equal(check.prepare("PRAGMA user_version").get()?.user_version, 8); } finally { check.close(); }
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades a version-four profile while preserving labels and sales", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v4-"));
  let store = new Store(folder);
  try {
    const profile = store.profile();
    profile.builtins.find(field => field.id === "name")!.label = "Issuer";
    store.saveProfile(profile);
    const coin = store.saveCoin(null, sample());
    const sold = store.sellCoin(coin.id, {
      soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
      platform: "Marketplace", customerName: "", customerContact: "", notes: ""
    });
    store.close();
    const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try {
      profile.builtins = profile.builtins.filter(field => !["grade", "provenance", "location"].includes(field.id));
      db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(profile));
      db.exec("PRAGMA user_version=4;");
    } finally { db.close(); }
    store = new Store(folder);
    assert.deepEqual(store.coin(coin.id), sold);
    assert.equal(store.profile().builtins.find(field => field.id === "name")?.label, "Issuer");
    for (const id of ["grade", "provenance", "location"])
      assert.equal(store.profile().builtins.find(field => field.id === id)?.visible, true);
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades version six, preserving sales and applying the legacy 10% target", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v6-"));
  let store = new Store(folder);
  try {
    const coin = store.saveCoin(null, sample());
    const sold = store.sellCoin(coin.id, {
      soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
      platform: "Marketplace", customerName: "Buyer", customerContact: "", notes: ""
    });
    const legacy = store.saveCoin(null, sample());
    const profile = store.profile();
    profile.builtins = profile.builtins.filter(field => field.id !== "desiredProfitBps");
    profile.builtins.push({ id: "desiredNet", label: "Desired net", visible: true });
    store.close();
    const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try {
      db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(profile));
      db.prepare("UPDATE coins SET data=? WHERE id=?").run(JSON.stringify({ ...sample(), status: "Purchased" }), legacy.id);
      db.exec("DROP TABLE sale_events; PRAGMA user_version=6;");
    } finally { db.close(); }
    store = new Store(folder);
    assert.deepEqual(store.coin(coin.id), sold);
    assert.equal(store.coin(legacy.id).status, "Purchased");
    assert.throws(() => store.saveCoin(legacy.id, store.coin(legacy.id)), /receipt date/);
    assert.equal(store.coin(coin.id).desiredProfitBps ?? 1000, 1000);
    assert.ok(store.profile().builtins.some(field => field.id === "desiredProfitBps"));
    assert.ok(!store.profile().builtins.some(field => field.id === "desiredNet"));
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades version seven profiles without changing sale history", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v7-"));
  let store = new Store(folder);
  try {
    const coin = store.saveCoin(null, sample());
    const sale = { soldDate: "2026-12-15", grossPrice: 20000, feeBps: 1250, fixedFee: 30, otherCosts: 500,
      platform: "Marketplace", customerName: "Buyer", customerContact: "Contact", notes: "Notes" };
    store.sellCoin(coin.id, sale);
    store.correctSale(coin.id, { ...sale, grossPrice: 21000 }, "Adjustment");
    const returned = store.returnSale(coin.id, { returnedDate: "2026-12-20", refund: 21000, feesRecovered: 0, returnCosts: 0, reason: "Return" });
    const profile = store.profile();
    profile.builtins.find(field => field.id === "name")!.label = "Issuer";
    profile.builtins.find(field => field.id === "location")!.visible = false;
    profile.builtins = profile.builtins.filter(field => !field.id.startsWith("sale.") && !field.id.startsWith("return."));
    store.close();
    const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
    try {
      db.prepare("UPDATE profile SET data=? WHERE id=1").run(JSON.stringify(profile));
      db.exec("PRAGMA user_version=7;");
    } finally { db.close(); }
    store = new Store(folder);
    assert.deepEqual(store.coin(coin.id), returned);
    assert.deepEqual(store.profile().builtins.slice(0, profile.builtins.length), profile.builtins);
    assert.ok(store.profile().builtins.some(field => field.id === "sale.customerName" && field.visible));
    assert.ok(store.profile().builtins.some(field => field.id === "return.refund" && field.visible));
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});

test("a failed profile migration rolls back the database version", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-migration-failure-"));
  const dbPath = path.join(folder, "dealer.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE profile (wrong_column TEXT); PRAGMA user_version=1;");
  db.close();
  try {
    assert.throws(() => new Store(folder));
    const check = new DatabaseSync(dbPath);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get()?.user_version, 1);
      assert.equal(check.prepare("SELECT name FROM sqlite_master WHERE name='coins'").get(), undefined);
    } finally { check.close(); }
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("desktop upgrades a version-one database without changing its coins", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "dealer-v1-"));
  const db = new DatabaseSync(path.join(folder, "dealer.sqlite"));
  try {
    db.exec(`CREATE TABLE settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE coins (id INTEGER PRIMARY KEY AUTOINCREMENT, stock_number TEXT UNIQUE, data TEXT NOT NULL, sale TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, coin_id INTEGER NOT NULL REFERENCES coins(id), kind TEXT NOT NULL, original_name TEXT NOT NULL, stored_name TEXT UNIQUE NOT NULL, mime TEXT NOT NULL);
      PRAGMA user_version=1;`);
    db.prepare("INSERT INTO settings VALUES(1,?)").run(JSON.stringify({ currency: "USD", platform: "Direct sale", feeBps: 0, fixedFee: 0 }));
    db.prepare("INSERT INTO coins(stock_number,data,created_at,updated_at) VALUES(?,?,?,?)").run("CD-0001", JSON.stringify(sample()), "created", "updated");
  } finally { db.close(); }
  const store = new Store(folder);
  try {
    assert.equal(store.coin(1).name, "Crispus");
    assert.equal(store.coin(1).stockNumber, "CD-0001");
    assert.equal(store.profile().ticketTemplate, null);
    assert.equal(store.saveCoin(null, sample()).stockNumber, "CD-0002");
  } finally { store.close(); rmSync(folder, { recursive: true, force: true }); }
});
