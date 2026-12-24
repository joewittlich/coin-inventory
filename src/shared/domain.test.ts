import { test } from "node:test";
import assert from "node:assert/strict";
import { costOf, feeFor, flipFor, listingPrice, validateCoin, validateSettings } from "./domain";
import { sample } from "./test-fixtures";
import { defaultProfile, profileFlip, validateProfile } from "./profile";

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

test("purchase cost includes all acquisition components", () => {
  assert.equal(costOf(sample()), 12800);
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
