import { test } from "node:test";
import assert from "node:assert/strict";
import { Attachment, AttachmentKind, Coin, Platform, Profile, Settings, Snapshot } from "./types";
import { profileFlip } from "./profile";
import { sample } from "./test-fixtures";
import { defaultTicketLayout } from "./ticket-layout";

// Parameterised behavioural contract for a desk backend. The desktop SQLite
// Store and the webdemo WebDesk must both pass this same suite so behaviour
// cannot drift between the product and the demo.

export interface ContractDesk {
  coin(id: number): Coin | Promise<Coin>;
  snapshot(): Snapshot | Promise<Snapshot>;
  saveCoin(id: number | null, input: unknown): Coin | Promise<Coin>;
  sellCoin(id: number, input: unknown): Coin | Promise<Coin>;
  saveSettings(value: unknown): Settings | Promise<Settings>;
  saveProfile(value: unknown): Profile | Promise<Profile>;
  addAttachment(coinId: number, kind: AttachmentKind, filename: string, bytes: Uint8Array): Attachment | Promise<Attachment>;
  readAttachment(id: number): Uint8Array | Promise<Uint8Array>;
}

export interface ContractHarness {
  desk: ContractDesk;
  reopen(): Promise<ContractHarness> | ContractHarness;
  cleanup(): Promise<void> | void;
}

export interface ContractHooks {
  /** Values that differ harmlessly per backend (e.g. the snapshot dataPath label). */
  dataPathIncludes?: string;
}

const SALE = {
  soldDate: "2026-12-15", grossPrice: 20000, platform: "Marketplace", feeBps: 1250, fixedFee: 30, otherCosts: 500,
  customerName: "Optional buyer", customerContact: "", notes: ""
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new TextEncoder().encode("%PDF-1.4\nInvoice sample\n%%EOF");

async function expectError(action: () => unknown, pattern: RegExp): Promise<void> {
  let error: unknown = null;
  try { await action(); } catch (caught) { error = caught; }
  assert.ok(error instanceof Error, `expected an error matching ${pattern}`);
  assert.match((error as Error).message, pattern);
}

export function runDeskContract(label: string, create: () => Promise<ContractHarness> | ContractHarness, platform: Platform, hooks: ContractHooks = {}): void {
  const t = (name: string, fn: () => Promise<void>) => test(`${label}: ${name}`, fn);

  t("defaults: empty desk with default USD settings and a platform-tagged snapshot", async () => {
    const harness = await create();
    const desk = harness.desk;
    try {
      const snapshot = await desk.snapshot();
      assert.deepEqual(snapshot.settings, { currency: "USD", platform: "Direct sale", feeBps: 0, fixedFee: 0 });
      assert.equal(snapshot.coins.length, 0);
      assert.equal(snapshot.attachments.length, 0);
      assert.equal(snapshot.platform, platform);
      if (hooks.dataPathIncludes) assert.ok(snapshot.dataPath.includes(hooks.dataPathIncludes));
      // Currency can still change while no stock exists.
      await desk.saveSettings({ currency: "GBP", platform: "Direct sale", feeBps: 0, fixedFee: 0 });
      assert.equal((await desk.snapshot()).settings.currency, "GBP");
      await expectError(() => desk.saveSettings({ currency: "JPY", platform: "Direct", feeBps: 0, fixedFee: 0 }), /two decimal/);
    } finally { await harness.cleanup(); }
  });

  t("IDs persist across restarts; reattribution stays in place; fee snapshots retained; currency locked with stock", async () => {
    let harness = await create();
    try {
      const desk = harness.desk;
      const first = await desk.saveCoin(null, sample());
      assert.equal(first.stockNumber, "CD-0001");
      const updated = await desk.saveCoin(first.id, { ...sample(), name: "Corrected attribution" });
      assert.equal(updated.stockNumber, first.stockNumber);
      await desk.saveSettings({ currency: "USD", platform: "Other", feeBps: 2000, fixedFee: 50 });
      assert.equal((await desk.coin(first.id)).feeBps, 1250);
      await expectError(() => desk.saveSettings({ currency: "EUR", platform: "Other", feeBps: 0, fixedFee: 0 }), /Currency cannot change/);
      await expectError(() => desk.saveCoin(null, { ...sample(), title: "" }), /required/);
      harness = await harness.reopen();
      assert.equal((await harness.desk.snapshot()).coins.length, 1);
      assert.equal((await harness.desk.saveCoin(null, sample())).stockNumber, "CD-0002");
      assert.equal((await harness.desk.coin(first.id)).name, "Corrected attribution");
      // A rejected draft never consumes a stock number.
      await expectError(() => harness.desk.saveCoin(null, { ...sample(), title: "" }), /required/);
      assert.equal((await harness.desk.saveCoin(null, sample())).stockNumber, "CD-0003");
    } finally { await harness.cleanup(); }
  });

  t("sale validates lifecycle, stores actual fees and profit inputs, and prevents duplicates", async () => {
    const harness = await create();
    try {
      const desk = harness.desk;
      await expectError(() => desk.saveCoin(null, { ...sample(), status: "Sold" }), /Create inventory/);
      const purchased = await desk.saveCoin(null, { ...sample(), status: "Purchased", receivedDate: "" });
      await expectError(() => desk.sellCoin(purchased.id, SALE), /receipt/);
      await desk.saveCoin(purchased.id, sample());
      await expectError(() => desk.sellCoin(purchased.id, { ...SALE, soldDate: "2026-12-09" }), /precede/);
      const sold = await desk.sellCoin(purchased.id, SALE);
      assert.equal(sold.status, "Sold");
      assert.equal(sold.sale?.fee, 2530);
      assert.equal(sold.sale?.net, 16970);
      assert.equal(sold.sale?.customerName, "Optional buyer");
      await expectError(() => desk.sellCoin(purchased.id, SALE), /already/);
      await expectError(() => desk.saveCoin(purchased.id, sample()), /locked/);
    } finally { await harness.cleanup(); }
  });

  t("separate processing and buyer charges persist on completed sales", async () => {
    let harness = await create();
    try {
      const desk = harness.desk;
      const coin = await desk.saveCoin(null, { ...sample(), feeBps: 400, processingBps: 290,
        buyerShipping: 499, buyerTax: 85, fixedFee: 30 });
      const sold = await desk.sellCoin(coin.id, { ...SALE, grossPrice: 1000, feeBps: 400,
        processingBps: 290, buyerShipping: 499, buyerTax: 85, fixedFee: 30, otherCosts: 0 });
      assert.equal(sold.sale?.fee, 116);
      assert.equal(sold.sale?.net, 884);
      harness = await harness.reopen();
      assert.deepEqual(await harness.desk.coin(coin.id), sold);
    } finally { await harness.cleanup(); }
  });

  t("profile and custom values survive edits, sales and restarts without changing sold records", async () => {
    let harness = await create();
    try {
      const desk = harness.desk;
      const profile = (await desk.snapshot()).profile;
      const id = "custom-11111111-1111-4111-8111-111111111111";
      const dateId = "custom-22222222-2222-4222-8222-222222222222";
      const numberId = "custom-33333333-3333-4333-8333-333333333333";
      const choiceId = "custom-44444444-4444-4444-8444-444444444444";
      profile.customFields.push(
        { id, label: "Collection", type: "text", visible: true, public: true, options: [] },
        { id: dateId, label: "Date", type: "date", visible: true, public: false, options: [] },
        { id: numberId, label: "Number", type: "number", visible: true, public: false, options: [] },
        { id: choiceId, label: "Grade", type: "dropdown", visible: true, public: false, options: ["Fine", "Good"] }
      );
      profile.ticketTemplate = `{{name}}\n{{${id}}}`;
      await desk.saveProfile(profile);
      const customValues = { [id]: "Cabinet A", [dateId]: "2025-02-28", [numberId]: "-1.25", [choiceId]: "Fine" };
      await expectError(() => desk.saveCoin(null, { ...sample(), customValues: { [dateId]: "2025-02-30" } }), /valid date/);
      await expectError(() => desk.saveCoin(null, { ...sample(), customValues: { [numberId]: "NaN" } }), /number/);
      await expectError(() => desk.saveCoin(null, { ...sample(), customValues: { [choiceId]: "Unknown" } }), /dropdown/);
      const coin = await desk.saveCoin(null, { ...sample(), customValues });
      assert.equal(profileFlip(coin, profile), "Crispus\nCabinet A");
      const hidden = structuredClone(profile);
      hidden.customFields[0]!.visible = false;
      hidden.customFields[0]!.label = "Cabinet";
      hidden.customFields[3]!.options = ["Good"];
      await desk.saveProfile(hidden);
      const edited = await desk.saveCoin(coin.id, { ...coin, customValues: { [choiceId]: "Fine" } });
      assert.deepEqual(edited.customValues, customValues);
      const sold = await desk.sellCoin(coin.id, SALE);
      const changed = structuredClone(hidden);
      changed.ticketTemplate = `Sold: {{name}} / {{${id}}}`;
      await desk.saveProfile(changed);
      assert.deepEqual(await desk.coin(coin.id), sold);
      assert.equal(profileFlip(await desk.coin(coin.id), changed), "Sold: Crispus / Cabinet A");
      await expectError(() => desk.saveCoin(coin.id, { ...coin, customValues: {} }), /locked/);
      await expectError(() => desk.saveProfile({ ...changed, customFields: changed.customFields.slice(1) }), /cannot be deleted/);
      const badType = structuredClone(changed);
      badType.customFields[0]!.type = "number";
      await expectError(() => desk.saveProfile(badType), /type cannot be changed/);
      harness = await harness.reopen();
      const snapshot = await harness.desk.snapshot();
      assert.deepEqual(snapshot.profile, changed);
      assert.deepEqual(snapshot.coins[0], sold);
    } finally { await harness.cleanup(); }
  });

  t("visual ticket and embedded graphic persist without modifying sold coins", async () => {
    let harness = await create();
    try {
      const desk = harness.desk;
      const coin = await desk.saveCoin(null, sample());
      const sold = await desk.sellCoin(coin.id, SALE);
      const profile = (await desk.snapshot()).profile;
      const layout = defaultTicketLayout();
      layout.graphics.push({ id: "graphic-11111111-1111-4111-8111-111111111111", name: "logo.png",
        dataUrl: "data:image/png;base64,iVBORw0KGgo=" });
      layout.backEnabled = true; layout.mode = "foldable";
      layout.back.push({ id: "item-22222222-2222-4222-8222-222222222222", type: "image",
        graphicId: layout.graphics[0]!.id, fit: "contain", x: 0, y: 0, width: 1, height: 1 });
      profile.ticketLayout = layout;
      await desk.saveProfile(profile);
      harness = await harness.reopen();
      assert.deepEqual((await harness.desk.snapshot()).profile.ticketLayout, layout);
      assert.deepEqual(await harness.desk.coin(coin.id), sold);
    } finally { await harness.cleanup(); }
  });

  t("attachments validate kind, size and contents; accepted files read back byte-identical", async () => {
    const harness = await create();
    try {
      const desk = harness.desk;
      const coin = await desk.saveCoin(null, sample());
      await expectError(() => desk.addAttachment(coin.id, "bogus" as AttachmentKind, "x.png", PNG), /Invalid attachment kind/);
      await expectError(() => desk.addAttachment(coin.id, "obverse", "invoice.pdf", PDF), /Photos must/);
      await expectError(() => desk.addAttachment(coin.id, "obverse", "fake.png", new TextEncoder().encode("not an image")), /contents/);
      await expectError(() => desk.addAttachment(coin.id, "obverse", "empty.png", new Uint8Array(0)), /nonempty file/);
      await expectError(() => desk.addAttachment(coin.id, "obverse", "huge.png", new Uint8Array(20 * 1024 * 1024 + 1)), /20 MB/);
      await expectError(() => desk.addAttachment(9999, "invoice", "invoice.pdf", PDF), /Coin not found/);
      const photo = await desk.addAttachment(coin.id, "obverse", "photo.png", PNG);
      assert.equal(photo.kind, "obverse");
      assert.equal(photo.mime, "image/png");
      assert.equal(photo.originalName, "photo.png");
      assert.deepEqual(Array.from(await desk.readAttachment(photo.id)), Array.from(PNG));
      const invoice = await desk.addAttachment(coin.id, "invoice", "invoice.pdf", PDF);
      assert.equal(invoice.mime, "application/pdf");
      assert.deepEqual(Array.from(await desk.readAttachment(invoice.id)), Array.from(PDF));
      assert.equal((await desk.snapshot()).attachments.length, 2);
    } finally { await harness.cleanup(); }
  });
}
