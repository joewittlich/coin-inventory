import { CoinInput, CustomField, CustomFieldType, Profile, SERIES } from "./types";
import { flipFor, text } from "./domain";
import { GraphicValidationCache, validateTicketLayout, validateTicketTemplate } from "./ticket-layout";

export interface FieldDefinition {
  name: string;
  label: string;
  type?: "date" | "money" | "percent" | "textarea";
  options?: readonly string[];
  required?: boolean;
  wide?: boolean;
  group: "coin" | "purchase" | "pricing" | "sale" | "return";
  hideable?: boolean;
  ticket?: boolean;
}

export const BUILTIN_FIELDS: FieldDefinition[] = [
  { name: "name", label: "Name / authority *", required: true, group: "coin", ticket: true },
  { name: "title", label: "Rank / type *", required: true, group: "coin", ticket: true },
  { name: "series", label: "Series", options: SERIES, group: "coin", hideable: true, ticket: true },
  { name: "confidence", label: "Attribution confidence", options: ["High", "Medium", "Low", "?"], group: "coin", hideable: true, ticket: true },
  { name: "dateStruck", label: "Issue date (not reign span)", group: "coin", hideable: true, ticket: true },
  { name: "denomination", label: "Denomination", group: "coin", hideable: true, ticket: true },
  { name: "mint", label: "Mint", group: "coin", hideable: true, ticket: true },
  { name: "mintmark", label: "Mintmark", group: "coin", hideable: true, ticket: true },
  { name: "obverse", label: "Obverse legend / type", type: "textarea", group: "coin", hideable: true, ticket: true },
  { name: "reverse", label: "Reverse legend / type", type: "textarea", group: "coin", hideable: true, ticket: true },
  { name: "diameter", label: "Diameter (mm)", group: "coin", hideable: true, ticket: true },
  { name: "weight", label: "Weight (g)", group: "coin", hideable: true, ticket: true },
  { name: "dieAxis", label: "Die axis (e.g. 6H)", group: "coin", hideable: true, ticket: true },
  { name: "catalogRef", label: "Primary catalog reference", group: "coin", hideable: true, ticket: true },
  { name: "grade", label: "Grade / condition", group: "coin", hideable: true, ticket: true },
  { name: "provenance", label: "Provenance", type: "textarea", group: "coin", hideable: true },
  { name: "location", label: "Storage location", group: "coin", hideable: true },
  { name: "notes", label: "Private notes / alternatives / secondary references", type: "textarea", wide: true, group: "coin", hideable: true },
  { name: "source", label: "Auction house / purchase source", group: "purchase", hideable: true },
  { name: "auctionLot", label: "Auction lot / invoice reference", group: "purchase", hideable: true },
  { name: "acquiredDate", label: "Purchase date *", type: "date", required: true, group: "purchase" },
  { name: "shippedDate", label: "Ship date", type: "date", group: "purchase", hideable: true },
  { name: "carrier", label: "Carrier", group: "purchase", hideable: true },
  { name: "trackingNumber", label: "Tracking number", group: "purchase", hideable: true },
  { name: "receivedDate", label: "Receipt date", type: "date", group: "purchase" },
  { name: "status", label: "Inventory status", options: ["Purchased", "Shipped", "Received", "Listed"], group: "purchase" },
  { name: "purchasePrice", label: "Hammer / purchase price", type: "money", group: "purchase" },
  { name: "buyerPremium", label: "Buyer premium (amount)", type: "money", group: "purchase" },
  { name: "shipping", label: "Purchase shipping", type: "money", group: "purchase" },
  { name: "tax", label: "Purchase tax", type: "money", group: "purchase" },
  { name: "desiredProfitBps", label: "Desired return on cost (%)", type: "percent", group: "pricing" },
  { name: "estimatedSaleCosts", label: "Estimated other selling costs", type: "money", group: "pricing" },
  { name: "estimatedShippingIncome", label: "Estimated shipping income received", type: "money", group: "pricing" },
  { name: "askingPrice", label: "Actual asking price", type: "money", group: "pricing", hideable: true },
  { name: "listingVenue", label: "Listing venue", group: "pricing", hideable: true },
  { name: "platform", label: "Sale platform *", required: true, group: "pricing" },
  { name: "feeBps", label: "Platform fee (%)", type: "percent", group: "pricing" },
  { name: "processingBps", label: "Payment processing fee (%)", type: "percent", group: "pricing" },
  { name: "buyerShipping", label: "Buyer-paid shipping (fee basis)", type: "money", group: "pricing" },
  { name: "buyerTax", label: "Buyer-paid tax (fee basis)", type: "money", group: "pricing" },
  { name: "fixedFee", label: "Fixed platform fee", type: "money", group: "pricing" },
  { name: "sale.soldDate", label: "Sale date *", type: "date", required: true, group: "sale" },
  { name: "sale.grossPrice", label: "Actual gross price sold", type: "money", group: "sale" },
  { name: "sale.platform", label: "Actual sale platform *", required: true, group: "sale" },
  { name: "sale.feeBps", label: "Actual platform fee (%)", type: "percent", group: "sale" },
  { name: "sale.processingBps", label: "Payment processing fee (%)", type: "percent", group: "sale" },
  { name: "sale.fixedFee", label: "Fixed platform fee", type: "money", group: "sale" },
  { name: "sale.buyerShipping", label: "Buyer-paid shipping (fee basis)", type: "money", group: "sale" },
  { name: "sale.buyerTax", label: "Buyer-paid tax (fee basis)", type: "money", group: "sale" },
  { name: "sale.actualFee", label: "Actual total fee (optional override)", type: "money", group: "sale" },
  { name: "sale.shippingIncome", label: "Shipping income received by seller", type: "money", group: "sale" },
  { name: "sale.otherCosts", label: "Other sale costs (shipping, etc.)", type: "money", group: "sale" },
  { name: "sale.customerName", label: "Customer name (optional)", group: "sale", hideable: true },
  { name: "sale.customerContact", label: "Contact / address (optional)", type: "textarea", group: "sale", hideable: true },
  { name: "sale.notes", label: "Private sale notes", type: "textarea", wide: true, group: "sale", hideable: true },
  { name: "sale.correctionReason", label: "Reason for correction", required: true, group: "sale" },
  { name: "return.returnedDate", label: "Date coin returned", type: "date", required: true, group: "return" },
  { name: "return.refund", label: "Refund paid by seller", type: "money", group: "return" },
  { name: "return.feesRecovered", label: "Fees recovered", type: "money", group: "return" },
  { name: "return.returnCosts", label: "Additional return costs", type: "money", group: "return" },
  { name: "return.reason", label: "Reason", required: true, wide: true, group: "return" }
];

export function defaultProfile(): Profile {
  return { builtins: BUILTIN_FIELDS.map(field => ({ id: field.name, label: field.label, visible: true })),
    customFields: [], ticketTemplate: null };
}

export function upgradeProfile(profile: Profile): Profile {
  const builtins = profile.builtins.filter(field => field.id !== "desiredNet");
  const known = new Set(builtins.map(field => field.id));
  const added = BUILTIN_FIELDS.filter(field => ["grade", "provenance", "location", "shippedDate", "carrier", "trackingNumber",
    "desiredProfitBps", "estimatedSaleCosts", "estimatedShippingIncome", "askingPrice", "listingVenue", "processingBps", "buyerShipping", "buyerTax"].includes(field.name) || field.group === "sale" || field.group === "return")
    .filter(field => !known.has(field.name))
    .map(field => ({ id: field.name, label: field.label, visible: true }));
  return validateProfile({ ...profile, builtins: [...builtins, ...added] });
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid profile data.");
  return value as Record<string, unknown>;
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Invalid profile field setting.");
  return value;
}

export function validateProfile(value: unknown, previous?: Profile, graphicCache?: GraphicValidationCache): Profile {
  const data = object(value);
  if (!Array.isArray(data.builtins) || data.builtins.length !== BUILTIN_FIELDS.length ||
      !Array.isArray(data.customFields) || data.customFields.length > 100)
    throw new Error("Invalid profile fields.");
  const seen = new Set<string>();
  const builtins = data.builtins.map(item => {
    const row = object(item);
    const definition = BUILTIN_FIELDS.find(field => field.name === row.id);
    if (!definition || seen.has(definition.name)) throw new Error("Invalid or duplicate built-in field.");
    seen.add(definition.name);
    const visible = flag(row.visible);
    if (!visible && !definition.hideable) throw new Error(`${definition.label} is required by the app and cannot be hidden.`);
    return { id: definition.name, label: text(row.label, "Field name", true), visible };
  });
  const types: readonly CustomFieldType[] = ["text", "textarea", "date", "number", "dropdown"];
  const customFields: CustomField[] = data.customFields.map(item => {
    const row = object(item);
    if (typeof row.id !== "string" || !/^custom-[a-f0-9-]{36}$/.test(row.id) || seen.has(row.id))
      throw new Error("Invalid or duplicate custom field ID.");
    seen.add(row.id);
    const type = types.find(item => item === row.type);
    if (!type) throw new Error("Invalid custom field type.");
    const prior = previous?.customFields.find(field => field.id === row.id);
    if (prior && prior.type !== type) throw new Error("An existing field's type cannot be changed.");
    if (!Array.isArray(row.options) || row.options.length > 100) throw new Error("Invalid dropdown options.");
    const options = row.options.map(option => text(option, "Dropdown option", true));
    if (new Set(options).size !== options.length || (type === "dropdown" && !options.length) ||
        (type !== "dropdown" && options.length)) throw new Error("Dropdown options must be unique and nonempty.");
    return { id: row.id, label: text(row.label, "Field name", true), type, options,
      visible: flag(row.visible), public: flag(row.public) };
  });
  if (previous?.customFields.some(field => !seen.has(field.id)))
    throw new Error("Existing custom fields cannot be deleted. Hide them instead.");
  if (data.ticketTemplate !== null && (typeof data.ticketTemplate !== "string" ||
      data.ticketTemplate.length > 10000 || !data.ticketTemplate.trim()))
    throw new Error("Ticket template must be nonempty text of at most 10,000 characters.");
  const ticketTemplate = data.ticketTemplate;
  const profile: Profile = { builtins, customFields, ticketTemplate, ticketLayout: null };
  if (ticketTemplate !== null) validateTemplate(ticketTemplate, profile);
  if (data.ticketLayout !== undefined && data.ticketLayout !== null)
    profile.ticketLayout = validateTicketLayout(data.ticketLayout, ticketFields(profile).map(field => field.id), graphicCache);
  return profile;
}

export function ticketFields(profile: Profile): { id: string; label: string }[] {
  return [
    { id: "stockNumber", label: "Stock number" },
    ...profile.builtins.filter(item => BUILTIN_FIELDS.some(field => field.name === item.id && field.ticket))
      .map(item => ({ id: item.id, label: item.label })),
    ...profile.customFields.filter(field => field.public).map(field => ({ id: field.id, label: field.label }))
  ];
}

function validateTemplate(template: string, profile: Profile): void {
  validateTicketTemplate(template, ticketFields(profile).map(field => field.id));
}

export function validateCustomValues(value: unknown, profile: Profile, existing: Record<string, string> = {}): Record<string, string> {
  if (value === undefined) return { ...existing };
  const data = object(value);
  const result: Record<string, string> = { ...existing };
  for (const [id, raw] of Object.entries(data)) {
    const field = profile.customFields.find(item => item.id === id);
    if (!field) throw new Error("Unknown custom field.");
    const current = text(raw, field.label);
    if (current && field.type === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(current) ||
        !Number.isFinite(Date.parse(current)) || new Date(current).toISOString().slice(0, 10) !== current))
      throw new Error(`${field.label} must be a valid date.`);
    if (current && field.type === "number" && (!/^-?\d+(?:\.\d+)?$/.test(current) || !Number.isFinite(Number(current))))
      throw new Error(`${field.label} must be a number.`);
    if (current && field.type === "dropdown" && !field.options.includes(current) && current !== existing[id])
      throw new Error(`${field.label} must be one of its dropdown options.`);
    result[id] = current;
  }
  return result;
}

export function profileFlip(coin: CoinInput & { stockNumber?: string }, profile: Profile): string {
  if (profile.ticketTemplate === null) return flipFor(coin);
  return renderTicketTemplate(profile.ticketTemplate, coin, profile);
}

export function renderTicketTemplate(template: string, coin: CoinInput & { stockNumber?: string }, profile: Profile): string {
  validateTemplate(template, profile);
  return template.replace(/\{\{([^{}]+)\}\}/g, (_match, id: string) => {
    const value = id.startsWith("custom-") ? coin.customValues?.[id] : coin[id as keyof typeof coin];
    return typeof value === "string" && value.trim() ? value.trim().replace(/[\r\n]+/g, " ") : "?";
  });
}
