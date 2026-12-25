import { CoinInput, SaleInput, SERIES, Settings } from "./types";

export function text(value: unknown, label: string, required = false): string {
  if (typeof value !== "string" || value.length > 10000) throw new Error(`${label} must be text of at most 10,000 characters.`);
  const cleaned = value.trim();
  if (required && !cleaned) throw new Error(`${label} is required.`);
  return cleaned;
}

export function money(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 100_000_000_000)
    throw new Error(`${label} must be a nonnegative amount with at most two decimal places.`);
  return value;
}

export function bps(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= 10000)
    throw new Error("Platform percentage must be between 0 and 99.99%.");
  return value;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid form data.");
  return value as Record<string, unknown>;
}

function date(value: unknown, label: string, required = false): string {
  const result = text(value, label, required);
  if (result && (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(Date.parse(result)) ||
      new Date(result).toISOString().slice(0, 10) !== result)) throw new Error(`${label} must be a valid date.`);
  return result;
}

export function validateSettings(value: unknown): Settings {
  const r = record(value);
  const currency = text(r.currency, "Currency", true).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Use a three-letter currency code.");
  const supported = Intl.supportedValuesOf("currency");
  if (!supported.includes(currency)) throw new Error("Unsupported currency code.");
  if (new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits !== 2)
    throw new Error("Version one supports currencies with two decimal places only.");
  const feeBps = bps(r.feeBps);
  const processingBps = r.processingBps === undefined ? 0 : bps(r.processingBps);
  validateCombinedRates(feeBps, processingBps);
  return { currency, platform: text(r.platform, "Platform", true), feeBps, fixedFee: money(r.fixedFee, "Fixed fee"),
    ...(r.processingBps === undefined ? {} : { processingBps }) };
}

function validateCombinedRates(commission: number, processing: number): void {
  if (commission + processing >= 10000) throw new Error("Combined fee percentages must be less than 100%.");
}

function extraFees(r: Record<string, unknown>, commission: number): { processingBps?: number; buyerShipping?: number; buyerTax?: number } {
  const processingBps = r.processingBps === undefined ? 0 : bps(r.processingBps);
  validateCombinedRates(commission, processingBps);
  return {
    ...(r.processingBps === undefined ? {} : { processingBps }),
    ...(r.buyerShipping === undefined ? {} : { buyerShipping: money(r.buyerShipping, "Buyer-paid shipping") }),
    ...(r.buyerTax === undefined ? {} : { buyerTax: money(r.buyerTax, "Buyer-paid tax") })
  };
}

export function validateCoin(value: unknown): CoinInput {
  const r = record(value);
  const customValues: Record<string, string> = {};
  if (r.customValues !== undefined) {
    for (const [key, value] of Object.entries(record(r.customValues))) {
      if (!/^custom-[a-f0-9-]{36}$/.test(key)) throw new Error("Invalid custom field ID.");
      customValues[key] = text(value, "Custom field");
    }
  }
  const series = SERIES.find(s => s === r.series);
  if (!series) throw new Error("Select a valid coin series.");
  const confidence = r.confidence;
  if (confidence !== "High" && confidence !== "Medium" && confidence !== "Low" && confidence !== "?")
    throw new Error("Select an attribution confidence.");
  const status = r.status;
  if (status !== "Purchased" && status !== "Received" && status !== "Listed" && status !== "Sold")
    throw new Error("Invalid inventory status.");
  const acquiredDate = date(r.acquiredDate, "Purchase date", true);
  const receivedDate = date(r.receivedDate, "Receipt date", status !== "Purchased");
  if (receivedDate && receivedDate < acquiredDate) throw new Error("Receipt date cannot precede purchase date.");
  const title = text(r.title, "Rank / type", true);
  if (title === "?") throw new Error("Rank / type cannot be ?. Use a known rank or a type label.");
  const diameter = text(r.diameter, "Diameter");
  const weight = text(r.weight, "Weight");
  for (const [label, measurement] of [["Diameter", diameter], ["Weight", weight]]) {
    if (measurement && measurement !== "?" && (!/^\d+(\.\d+)?$/.test(measurement!) || Number(measurement) <= 0))
      throw new Error(`${label} must be a positive number, blank, or ?.`);
  }
  const dieAxis = text(r.dieAxis, "Die axis").toUpperCase();
  if (dieAxis && dieAxis !== "?" && !/^(?:[1-9]|1[0-2])H$/.test(dieAxis)) throw new Error("Die axis must be 1H through 12H, blank, or ?.");
  return {
    name: text(r.name, "Name", true), title, series, confidence, status, acquiredDate, receivedDate,
    dateStruck: text(r.dateStruck, "Issue date"), mint: text(r.mint, "Mint"), mintmark: text(r.mintmark, "Mintmark"),
    obverse: text(r.obverse, "Obverse"), reverse: text(r.reverse, "Reverse"), diameter, weight, dieAxis,
    denomination: text(r.denomination, "Denomination"), catalogRef: text(r.catalogRef, "Primary catalog"),
    notes: text(r.notes, "Notes"), source: text(r.source, "Auction / source"), auctionLot: text(r.auctionLot, "Lot / invoice reference"),
    purchasePrice: money(r.purchasePrice, "Hammer / purchase price"), buyerPremium: money(r.buyerPremium, "Buyer premium"),
    shipping: money(r.shipping, "Shipping"), tax: money(r.tax, "Tax"), desiredNet: money(r.desiredNet, "Desired net proceeds"),
    platform: text(r.platform, "Platform", true), feeBps: bps(r.feeBps), fixedFee: money(r.fixedFee, "Fixed fee"),
    ...extraFees(r, bps(r.feeBps)),
    customValues
  };
}

export function validateSale(value: unknown): SaleInput {
  const r = record(value);
  return {
    soldDate: date(r.soldDate, "Sale date", true), grossPrice: money(r.grossPrice, "Sold price"),
    feeBps: bps(r.feeBps), fixedFee: money(r.fixedFee, "Fixed fee"), otherCosts: money(r.otherCosts, "Other sale costs"),
    ...extraFees(r, bps(r.feeBps)),
    platform: text(r.platform, "Sale platform", true), customerName: text(r.customerName, "Customer name"),
    customerContact: text(r.customerContact, "Customer contact"), notes: text(r.notes, "Sale notes")
  };
}

export function feeFor(gross: number, feeBps: number, fixedFee: number, processingBps = 0, buyerShipping = 0, buyerTax = 0): number {
  const commission = (BigInt(gross) * BigInt(feeBps) + 5000n) / 10000n;
  const processing = (BigInt(gross + buyerShipping + buyerTax) * BigInt(processingBps) + 5000n) / 10000n;
  return Number(commission + processing) + fixedFee;
}

export function listingPrice(desiredNet: number, feeBps: number, fixedFee: number, processingBps = 0, buyerShipping = 0, buyerTax = 0): number {
  money(desiredNet, "Desired net"); bps(feeBps); bps(processingBps); money(fixedFee, "Fixed fee");
  money(buyerShipping, "Buyer-paid shipping"); money(buyerTax, "Buyer-paid tax");
  validateCombinedRates(feeBps, processingBps);
  const denominator = BigInt(10000 - feeBps - processingBps);
  // Two independent rounding errors can improve net by at most one cent.
  // Scan from that lower bound because net is not necessarily monotonic.
  const numerator = BigInt(desiredNet + fixedFee - 1) * 10000n + BigInt(buyerShipping + buyerTax) * BigInt(processingBps);
  let gross = numerator > 0n ? Number((numerator + denominator - 1n) / denominator) : 0;
  while (gross - feeFor(gross, feeBps, fixedFee, processingBps, buyerShipping, buyerTax) < desiredNet) gross++;
  return gross;
}

export function costOf(coin: Pick<CoinInput, "purchasePrice" | "buyerPremium" | "shipping" | "tax">): number {
  return coin.purchasePrice + coin.buyerPremium + coin.shipping + coin.tax;
}

export function flipFor(coin: CoinInput): string {
  const known = (s: string) => s.trim() || "?";
  const line = (s: string) => known(s).replace(/[\r\n]+/g, " ");
  const republican = coin.series === "roman" && coin.title.toLowerCase().includes("moneyer");
  return [
    ...(republican ? ["Roman Republic", `${line(coin.name)}, ${line(coin.title)}`] : [`${line(coin.name)}, ${line(coin.title)}`]),
    line(coin.dateStruck), line([coin.mint, coin.mintmark].filter(Boolean).join(" ")),
    `OBV: ${line(coin.obverse)}`, `REV: ${line(coin.reverse)}`,
    `${line(coin.diameter)}mm ${line(coin.weight)}g ${line(coin.dieAxis)}`,
    line(coin.denomination), line(coin.catalogRef)
  ].join("\n");
}
