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
  group: "coin" | "purchase" | "pricing";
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
  { name: "notes", label: "Private notes / alternatives / secondary references", type: "textarea", wide: true, group: "coin", hideable: true },
  { name: "source", label: "Auction house / purchase source", group: "purchase", hideable: true },
  { name: "auctionLot", label: "Auction lot / invoice reference", group: "purchase", hideable: true },
  { name: "acquiredDate", label: "Purchase date *", type: "date", required: true, group: "purchase" },
  { name: "receivedDate", label: "Receipt date", type: "date", group: "purchase" },
  { name: "status", label: "Inventory status", options: ["Purchased", "Received", "Listed"], group: "purchase" },
  { name: "purchasePrice", label: "Hammer / purchase price", type: "money", group: "purchase" },
  { name: "buyerPremium", label: "Buyer premium (amount)", type: "money", group: "purchase" },
  { name: "shipping", label: "Purchase shipping", type: "money", group: "purchase" },
  { name: "tax", label: "Purchase tax", type: "money", group: "purchase" },
  { name: "desiredNet", label: "Desired net proceeds", type: "money", group: "pricing" },
  { name: "platform", label: "Sale platform *", required: true, group: "pricing" },
  { name: "feeBps", label: "Platform fee (%)", type: "percent", group: "pricing" },
  { name: "fixedFee", label: "Fixed platform fee", type: "money", group: "pricing" }
];

export function defaultProfile(): Profile {
  return { builtins: BUILTIN_FIELDS.map(field => ({ id: field.name, label: field.label, visible: true })),
    customFields: [], ticketTemplate: null };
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
