import { test } from "node:test";
import assert from "node:assert/strict";
import { costOf, feeFor, flipFor, listingPrice, priceForProfit, targetProfit, validateCoin, validateSettings } from "./domain";
import { sample } from "./test-fixtures";
import { defaultProfile, profileFlip, validateProfile } from "./profile";
import { defaultTicketLayout, GraphicValidationCache, validateTicketLayout } from "./ticket-layout";

test("listing price reaches net target and no lower cent does, including boundary rounding", () => {
  for (const target of [0, 1, 99, 100, 18000, 100_000_000_000]) {
    for (const percent of [0, 1250, 9999]) {
      for (const fixed of [0, 30, 10000]) {
        const price = listingPrice(target, percent, fixed);
        assert.ok(price - feeFor(price, percent, fixed) >= target);
        if (price > 0) assert.ok(price - 1 - feeFor(price - 1, percent, fixed) < target);
      }
    }
  }
  assert.equal(feeFor(4, 1250, 30), 31);
  assert.throws(() => listingPrice(100, 10000, 0), /percentage/);
  assert.throws(() => listingPrice(-1, 0, 0), /nonnegative/);
});

test("separate commission and processing include buyer shipping and tax", () => {
  assert.equal(feeFor(1000, 400, 30, 290, 499, 85), 116);
  for (const target of [0, 1, 50, 1000, 20000]) {
    const gross = listingPrice(target, 400, 30, 290, 499, 85);
    assert.ok(gross - feeFor(gross, 400, 30, 290, 499, 85) >= target);
    for (let i = Math.max(0, gross - 5); i < gross; i++)
      assert.ok(i - feeFor(i, 400, 30, 290, 499, 85) < target);
  }
  assert.throws(() => listingPrice(100, 8000, 0, 2000), /Combined/);
});

test("listing price is the first qualifying cent even when separately rounded fees jump together", () => {
  for (const [commission, processing] of [[400, 290], [2500, 2500], [6000, 3500]]) {
    for (let target = 0; target <= 200; target++) {
      let expected = 0;
      while (expected - feeFor(expected, commission!, 30, processing!, 499, 85) < target) expected++;
      assert.equal(listingPrice(target, commission!, 30, processing!, 499, 85), expected);
    }
  }
});

test("purchase cost includes all acquisition components", () => {
  assert.equal(costOf(sample()), 12800);
  assert.equal(costOf({ ...sample(), shipping: undefined }), null);
  assert.throws(() => priceForProfit({ ...sample(), shipping: undefined }), /purchase costs/);
});

test("return on cost includes estimated selling expenses and shipping income", () => {
  const coin = { ...sample(), purchasePrice: 10000, buyerPremium: 0, shipping: 0, tax: 0,
    desiredProfitBps: 1000, estimatedSaleCosts: 500, estimatedShippingIncome: 300, feeBps: 400,
    processingBps: 290, buyerShipping: 499, buyerTax: 85, fixedFee: 30 };
  const price = priceForProfit(coin);
  const profit = (gross: number) => gross + 300 - feeFor(gross, 400, 30, 290, 499, 85) - 500 - 10000;
  assert.equal(targetProfit(10000, 1000), 1000);
  assert.ok(profit(price) >= 1000);
  for (let gross = 0; gross < price; gross++) assert.ok(profit(gross) < 1000);
  assert.equal(targetProfit(101, 1000), 11);
  assert.equal(priceForProfit({ ...coin, estimatedShippingIncome: 20000 }), 0);
});

test("public flip has eight lines, Republican exception has nine, and private data stays out", () => {
  const flip = flipFor(sample());
  assert.equal(flip.split("\n").length, 8);
  assert.equal(flip.split("\n")[6], "AE3 Nummus");
  assert.equal(flip.split("\n")[7], "RIC VII HER 23");
  assert.ok(!flip.includes("Private note"));
  assert.ok(!flip.includes("Auction"));
  const republican = flipFor({ ...sample(), name: "Appius Claudius Pulcher", title: "Moneyer", obverse: "Head\nwith helmet" });
  assert.equal(republican.split("\n").length, 9);
  assert.equal(republican.split("\n")[0], "Roman Republic");
});

test("custom tickets preserve lines and reject private or unknown fields", () => {
  const profile = defaultProfile();
  assert.equal(profileFlip(sample(), profile), flipFor(sample()));
  profile.ticketTemplate = "  {{name}}\n{{mint}}: {{obverse}}\n{{denomination}}  ";
  const checked = validateProfile(profile);
  assert.equal(profileFlip({ ...sample(), obverse: "one\ntwo", mint: "" }, checked), "  Crispus\n?: one two\nAE3 Nummus  ");
  assert.equal(profileFlip({ ...sample(), stockNumber: "CD-0001" }, validateProfile({ ...profile, ticketTemplate: "{{stockNumber}}" })), "CD-0001");
  assert.equal(profileFlip(sample(), validateProfile({ ...profile, ticketTemplate: "{{stockNumber}}" })), "?");
  assert.throws(() => validateProfile({ ...profile, ticketTemplate: "{{notes}}" }), /private/);
  assert.throws(() => validateProfile({ ...profile, ticketTemplate: "{{customerName}}" }), /private/);
  assert.throws(() => validateProfile({ ...profile, ticketTemplate: "{{name" }), /placeholder/);
  const fieldId = "custom-66666666-6666-4666-8666-666666666666";
  profile.customFields.push({ id: fieldId, label: "Private", type: "text", visible: true, public: false, options: [] });
  assert.throws(() => validateProfile({ ...profile, ticketTemplate: `{{${fieldId}}}` }), /private/);
  const changed = structuredClone(profile);
  changed.builtins.find(field => field.id === "title")!.visible = false;
  assert.throws(() => validateProfile(changed), /cannot be hidden/);
  const hiddenRefund = structuredClone(profile);
  hiddenRefund.builtins.find(field => field.id === "return.refund")!.visible = false;
  assert.throws(() => validateProfile(hiddenRefund), /cannot be hidden/);
  assert.throws(() => validateProfile({ ...profile, ticketTemplate: "{{sale.customerName}}" }), /private/);
});

test("visual layouts validate geometry, graphics, public fields, and print mode", () => {
  const profile = defaultProfile();
  const layout = defaultTicketLayout();
  const graphicId = "graphic-11111111-1111-4111-8111-111111111111";
  layout.graphics.push({ id: graphicId, name: "logo.png", dataUrl: "data:image/png;base64,iVBORw0KGgo=" });
  layout.backEnabled = true;
  layout.mode = "duplex";
  layout.back.push({ id: "item-22222222-2222-4222-8222-222222222222", type: "image", graphicId, fit: "cover",
    x: 0, y: 0, width: 1, height: 1 });
  profile.ticketLayout = layout;
  assert.deepEqual(validateProfile(profile).ticketLayout, layout);
  const outside = structuredClone(profile);
  outside.ticketLayout!.front[0]!.x = 0.9;
  assert.throws(() => validateProfile(outside), /fit inside/);
  const privateText = structuredClone(profile);
  privateText.ticketLayout!.front.push({ id: "item-33333333-3333-4333-8333-333333333333", type: "text",
    text: "{{notes}}", fontSize: 8, x: 0, y: 0, width: 0.5, height: 0.5 });
  assert.throws(() => validateProfile(privateText), /private/);
  const missing = structuredClone(profile);
  missing.ticketLayout!.graphics = [];
  assert.throws(() => validateProfile(missing), /missing/);
  const malformed = structuredClone(profile);
  malformed.ticketLayout!.graphics[0]!.dataUrl = "data:image/png;base64,bm90IGFuIGltYWdl";
  assert.throws(() => validateProfile(malformed), /contents/);
  const oversized = structuredClone(profile);
  oversized.ticketLayout!.graphics[0]!.dataUrl = `data:image/png;base64,${"A".repeat(3_000_000)}`;
  assert.throws(() => validateProfile(oversized), /2 MB/);
  const dimensions = structuredClone(profile);
  dimensions.ticketLayout!.widthIn = 2.01;
  assert.throws(() => validateProfile(dimensions), /Ticket width/);
  const mode = structuredClone(profile);
  mode.ticketLayout!.backEnabled = false;
  assert.throws(() => validateProfile(mode), /Enable the back/);
});

test("preview graphic cache revalidates changes and never bypasses persistence validation", () => {
  const profile = defaultProfile();
  const layout = defaultTicketLayout();
  const graphic = { id: "graphic-11111111-1111-4111-8111-111111111111", name: "logo.png",
    dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
  layout.graphics.push(graphic);
  profile.ticketLayout = layout;
  const cache = new GraphicValidationCache();
  const original = globalThis.atob;
  let decodes = 0;
  globalThis.atob = value => { decodes++; return original(value); };
  try {
    validateProfile(profile, undefined, cache);
    validateTicketLayout(layout, ["name"], cache);
    assert.equal(decodes, 1);
    layout.widthIn = 3;
    assert.throws(() => validateProfile(profile, undefined, cache), /Ticket width/);
    layout.widthIn = 1.75;
    graphic.dataUrl = "data:image/png;base64,bm90IGFuIGltYWdl";
    assert.throws(() => validateProfile(profile, undefined, cache), /contents/);
    graphic.dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    validateProfile(profile, undefined, cache);
    assert.equal(decodes, 2);
    validateProfile(profile);
    assert.equal(decodes, 3);
    layout.graphics[0] = { ...graphic };
    validateProfile(profile, undefined, cache);
    assert.equal(decodes, 4);
  } finally {
    globalThis.atob = original;
  }
});

test("validation rejects bad dates, unknown ranks, unsupported currencies and invalid money", () => {
  assert.throws(() => validateCoin({ ...sample(), receivedDate: "2026-02-30" }), /valid date/);
  assert.throws(() => validateCoin({ ...sample(), receivedDate: "2026-11-30" }), /precede/);
  assert.throws(() => validateCoin({ ...sample(), title: "?" }), /Rank/);
  assert.throws(() => validateCoin({ ...sample(), purchasePrice: 10.2 }), /decimal/);
  assert.throws(() => validateCoin({ ...sample(), dieAxis: "13H" }), /Die axis/);
  assert.throws(() => validateSettings({ currency: "JPY", platform: "Direct", feeBps: 0, fixedFee: 0 }), /two decimal/);
  assert.throws(() => validateSettings({ currency: "ZZZ", platform: "Direct", feeBps: 0, fixedFee: 0 }), /Unsupported/);
});
