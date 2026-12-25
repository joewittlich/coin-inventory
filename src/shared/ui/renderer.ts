import { costOf, feeFor, priceForProfit, targetProfit, validateCoin, validateSale, validateSettings } from "../domain";
import { BUILTIN_FIELDS, profileFlip, ticketFields, validateCustomValues, validateProfile } from "../profile";
import { GraphicValidationCache } from "../ticket-layout";
import { WHATNOT_COINS } from "../platform-presets";
import { Coin, CoinInput, CustomFieldType, DeskAPI, Profile, Result, SaleInput, Snapshot } from "../types";
import { TicketDesigner } from "./ticket-designer";
import { assertPrintReady, createPrintPages, ticketFace } from "./ticket-render";

declare global { interface Window { desk: DeskAPI } }
let state: Snapshot;
let selected: Coin | null = null;
let pendingCoin: CoinInput | null = null;
let pendingSale: SaleInput | null = null;
let correctionReason = "";
let saleMode: "new" | "correction" = "new";
let busy = false;
let dirty = false;
let photoGeneration = 0;
let profileDraft: Profile;
let currentView: "inventory" | "editor" | "settings" | "profile" = "inventory";
let designer: TicketDesigner;
const graphicPreviewCache = new GraphicValidationCache();

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.querySelector<T>(`#${id}`);
  if (!node) throw new Error(`Missing UI element: ${id}`);
  return node;
}
function unwrap<T>(result: Result<T>): T { if (!result.ok) throw new Error(result.error); return result.value; }
function notify(message: string, error = false): void {
  const node = el("notification");
  node.textContent = message;
  node.className = error ? "error" : "";
  node.hidden = false;
}
async function run(action: () => void | Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  try { await action(); }
  catch (error) { notify(error instanceof Error ? error.message : String(error), true); }
  finally { busy = false; document.body.removeAttribute("aria-busy"); }
}
function click(id: string, action: () => void | Promise<void>): void {
  el(id).addEventListener("click", () => { void run(action); });
}
function currency(cents: number): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: state.settings.currency }).format(cents / 100);
}
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function amount(raw: FormDataEntryValue | null, label: string): number {
  if (typeof raw !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new Error(`${label}: enter a nonnegative amount with up to two decimal places.`);
  const [whole, fraction = ""] = raw.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
function formValues(formId: string, monetary: string[]): Record<string, unknown> {
  const data = new FormData(el<HTMLFormElement>(formId));
  const value: Record<string, unknown> = Object.fromEntries(data);
  for (const name of monetary) value[name] = amount(data.get(name), name);
  value.feeBps = amount(data.get("feeBps"), "Fee percentage");
  value.processingBps = amount(data.get("processingBps"), "Processing percentage");
  return value;
}
const purchaseMoney = ["purchasePrice", "buyerPremium", "shipping", "tax"];
const coinMoney = ["estimatedSaleCosts", "estimatedShippingIncome", "fixedFee", "buyerShipping", "buyerTax"];
function coinValue(): CoinInput {
  const form = new FormData(el<HTMLFormElement>("coin-form"));
  const customValues = { ...(selected?.customValues ?? {}) };
  for (const field of state.profile.customFields) {
    if (field.visible) {
      const value = form.get(field.id);
      if (typeof value !== "string") throw new Error(`Missing field: ${field.label}`);
      customValues[field.id] = value;
    }
  }
  const values: Record<string, unknown> = { ...(selected ?? blankCoin()), ...formValues("coin-form", coinMoney),
    desiredProfitBps: amount(form.get("desiredProfitBps"), "Desired return"),
    customValues: validateCustomValues(customValues, state.profile, selected?.customValues) };
  for (const name of purchaseMoney) {
    const raw = form.get(name);
    if (raw === "") delete values[name];
    else values[name] = amount(raw, name);
  }
  if (form.has("askingPrice")) {
    const raw = form.get("askingPrice");
    if (raw === "") delete values.askingPrice;
    else values.askingPrice = amount(raw, "Asking price");
  }
  return validateCoin(values);
}
function saleValue(): SaleInput {
  const form = new FormData(el<HTMLFormElement>("sale-form"));
  const values = { customerName: "", customerContact: "", notes: "",
    ...(saleMode === "correction" ? selected?.sale : {}),
    ...formValues("sale-form", ["grossPrice", "fixedFee", "otherCosts", "shippingIncome", "buyerShipping", "buyerTax"]) };
  const actualFee = form.get("actualFee");
  if (actualFee === "") delete values.actualFee;
  else values.actualFee = amount(actualFee, "Actual fee");
  return validateSale(values);
}

interface Field {
  name: string; label: string; type?: "date" | "money" | "percent" | "textarea"; options?: readonly string[]; required?: boolean; wide?: boolean;
}
const pricingFields: Field[] = BUILTIN_FIELDS.filter(field => field.group === "pricing");

function dialogFields(group: "sale" | "return"): Field[] {
  return state.profile.builtins.filter(field => field.visible).flatMap(field => {
    const definition = BUILTIN_FIELDS.find(item => item.name === field.id);
    if (!definition) throw new Error("Unknown profile field.");
    if (definition.group !== group) return [];
    if (definition.name === "sale.correctionReason" && saleMode !== "correction") return [];
    return [{ ...definition, name: definition.name.slice(group.length + 1), label: field.label }];
  });
}

function calculatedFee(gross: number, values: { feeBps: number; fixedFee: number; processingBps?: number; buyerShipping?: number; buyerTax?: number }): number {
  return feeFor(gross, values.feeBps, values.fixedFee, values.processingBps, values.buyerShipping, values.buyerTax);
}

function feeDetails(values: { feeBps: number; fixedFee: number; processingBps?: number; buyerShipping?: number; buyerTax?: number }): string {
  return `Commission: ${(values.feeBps / 100).toFixed(2)}% | Processing: ${((values.processingBps ?? 0) / 100).toFixed(2)}% | Fixed: ${currency(values.fixedFee)}\nBuyer-paid shipping: ${currency(values.buyerShipping ?? 0)} | Buyer-paid tax: ${currency(values.buyerTax ?? 0)}`;
}

function suggestedPrice(coin: CoinInput): number {
  return priceForProfit(coin);
}

function applyPlatformPreset(selectId: string, formId: string): void {
  const choice = el<HTMLSelectElement>(selectId);
  if (!choice.value) return;
  if (choice.value !== "whatnot") throw new Error("Unknown platform preset.");
  const currencyCode = formId === "settings-form"
    ? el<HTMLFormElement>(formId).querySelector<HTMLInputElement>('[name="currency"]')?.value.trim().toUpperCase()
    : state.settings.currency;
  if (currencyCode !== "USD") { choice.value = ""; throw new Error("The Whatnot preset applies to U.S. dollar sales only."); }
  const form = el<HTMLFormElement>(formId);
  for (const [name, value] of Object.entries(WHATNOT_COINS)) {
    const control = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (!control) throw new Error(`Missing platform field: ${name}`);
    control.value = typeof value === "number" ? (value / 100).toFixed(2) : value;
  }
  choice.value = "";
  if (formId === "coin-form") { dirty = true; preview(); }
  if (formId === "sale-form") salePreview();
}

function fields(container: string, definitions: Field[], values: object): void {
  const target = el(container);
  target.replaceChildren();
  const data = values as Record<string, unknown>;
  for (const field of definitions) {
    const label = document.createElement("label");
    label.textContent = field.label;
    if (field.wide) label.className = "wide";
    let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (field.options) {
      input = document.createElement("select");
      for (const option of field.options) {
        const node = document.createElement("option");
        node.value = option; node.textContent = option; input.append(node);
      }
    } else if (field.type === "textarea") input = document.createElement("textarea");
    else {
      input = document.createElement("input");
      input.type = field.type === "date" ? "date" : "text";
      if (field.type === "money" || field.type === "percent") input.inputMode = "decimal";
    }
    input.name = field.name;
    input.required = field.required ?? false;
    const value = data[field.name];
    input.value = (field.type === "money" || field.type === "percent")
      ? [...purchaseMoney, "askingPrice", "grossPrice", "actualFee", "shippingIncome", "otherCosts", "refund", "feesRecovered", "returnCosts"].includes(field.name) && value === undefined ? "" : (Number(value ?? (field.name === "desiredProfitBps" ? 1000 : 0)) / 100).toFixed(2)
      : String(value ?? "");
    label.append(input); target.append(label);
  }
}

function appendCustomFields(coin: CoinInput): void {
  const target = el("coin-fields");
  for (const field of state.profile.customFields.filter(item => item.visible)) {
    const label = document.createElement("label");
    label.textContent = field.label;
    const value = coin.customValues?.[field.id] ?? "";
    let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (field.type === "dropdown") {
      input = document.createElement("select");
      for (const option of ["", ...field.options, ...(value && !field.options.includes(value) ? [value] : [])]) {
        const node = document.createElement("option"); node.value = option; node.textContent = option || "—"; input.append(node);
      }
    } else if (field.type === "textarea") {
      input = document.createElement("textarea");
      label.className = "wide";
    } else {
      input = document.createElement("input");
      input.type = field.type === "date" ? "date" : "text";
      if (field.type === "number") input.inputMode = "decimal";
    }
    input.name = field.id;
    input.value = value;
    label.append(input);
    target.append(label);
  }
}

function profileInput(row: HTMLElement, key: string): HTMLInputElement | HTMLTextAreaElement {
  const input = row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${key}"]`);
  if (!input) throw new Error("Missing profile field control.");
  return input;
}

function profileCheckbox(row: HTMLElement, key: string): HTMLInputElement {
  const input = row.querySelector<HTMLInputElement>(`input[type="checkbox"][data-field="${key}"]`);
  if (!input) throw new Error("Missing profile field control.");
  return input;
}

function readProfileDraft(): void {
  for (const row of el("profile-builtins").querySelectorAll<HTMLElement>(".profile-row")) {
    const field = profileDraft.builtins.find(item => item.id === row.dataset.id);
    if (!field) throw new Error("Unknown profile field.");
    field.label = profileInput(row, "label").value;
    const visible = row.querySelector<HTMLInputElement>('[data-field="visible"]');
    if (visible) field.visible = visible.checked;
  }
  for (const row of el("profile-custom").querySelectorAll<HTMLElement>(".profile-row")) {
    const field = profileDraft.customFields.find(item => item.id === row.dataset.id);
    if (!field) throw new Error("Unknown custom field.");
    field.label = profileInput(row, "label").value;
    field.visible = profileCheckbox(row, "visible").checked;
    field.public = profileCheckbox(row, "public").checked;
    if (field.type === "dropdown")
      field.options = profileInput(row, "options").value.split(/\r?\n/).map(option => option.trim()).filter(Boolean);
  }
  profileDraft.ticketTemplate = el<HTMLInputElement>("ticket-default").checked ? null : el<HTMLTextAreaElement>("ticket-template").value;
}

function profileLabel(title: string, key: string, value: string): HTMLLabelElement {
  const label = document.createElement("label"); label.textContent = title;
  const input = document.createElement("input"); input.dataset.field = key; input.value = value;
  label.append(input); return label;
}

function profileCheck(title: string, key: string, checked: boolean): HTMLLabelElement {
  const label = document.createElement("label"); label.className = "check";
  const input = document.createElement("input"); input.type = "checkbox"; input.dataset.field = key; input.checked = checked;
  label.append(input, document.createTextNode(title)); return label;
}

function moveButton(title: string, action: () => void): HTMLButtonElement {
  const button = document.createElement("button"); button.type = "button"; button.textContent = title;
  button.addEventListener("click", () => { void run(() => { readProfileDraft(); action(); dirty = true; renderProfile(); }); });
  return button;
}

function renderProfile(): void {
  const builtins = el("profile-builtins"); builtins.replaceChildren();
  for (const group of ["coin", "purchase", "pricing", "sale", "return"] as const) {
    const heading = document.createElement("h4"); heading.textContent = {
      coin: "Coin record", purchase: "Purchase & receipt", pricing: "Sale target", sale: "Completed sale", return: "Customer return"
    }[group];
    builtins.append(heading);
    const items = profileDraft.builtins.filter(item => BUILTIN_FIELDS.find(def => def.name === item.id)?.group === group);
    items.forEach((field, index) => {
      const definition = BUILTIN_FIELDS.find(item => item.name === field.id);
      if (!definition) throw new Error("Unknown profile field.");
      const row = document.createElement("div"); row.className = "profile-row"; row.dataset.id = field.id;
      row.append(profileLabel(`Name for ${definition.label}`, "label", field.label));
      if (definition.hideable) row.append(profileCheck("Show", "visible", field.visible));
      const move = (offset: number) => {
        const a = profileDraft.builtins.findIndex(item => item.id === field.id);
        const other = items[index + offset];
        if (!other) return;
        const b = profileDraft.builtins.findIndex(item => item.id === other.id);
        [profileDraft.builtins[a], profileDraft.builtins[b]] = [profileDraft.builtins[b]!, profileDraft.builtins[a]!];
      };
      const up = moveButton("↑", () => move(-1)); up.disabled = index === 0; up.setAttribute("aria-label", `Move ${field.label} up`);
      const down = moveButton("↓", () => move(1)); down.disabled = index === items.length - 1; down.setAttribute("aria-label", `Move ${field.label} down`);
      row.append(up, down); builtins.append(row);
    });
  }
  const custom = el("profile-custom"); custom.replaceChildren();
  profileDraft.customFields.forEach((field, index) => {
    const row = document.createElement("div"); row.className = "profile-row"; row.dataset.id = field.id;
    row.append(profileLabel(`Field name (${field.type})`, "label", field.label),
      profileCheck("Show", "visible", field.visible), profileCheck("Public", "public", field.public));
    const move = (offset: number) => {
      const other = index + offset;
      if (other < 0 || other >= profileDraft.customFields.length) return;
      [profileDraft.customFields[index], profileDraft.customFields[other]] = [profileDraft.customFields[other]!, profileDraft.customFields[index]!];
    };
    const up = moveButton("↑", () => move(-1)); up.disabled = index === 0; up.setAttribute("aria-label", `Move ${field.label} up`);
    const down = moveButton("↓", () => move(1)); down.disabled = index === profileDraft.customFields.length - 1; down.setAttribute("aria-label", `Move ${field.label} down`);
    row.append(up, down);
    if (!state.profile.customFields.some(existing => existing.id === field.id)) {
      row.append(moveButton("Remove", () => { profileDraft.customFields = profileDraft.customFields.filter(item => item.id !== field.id); }));
    }
    if (field.type === "dropdown") {
      const label = document.createElement("label"); label.className = "profile-options"; label.textContent = "Dropdown options (one per line)";
      const textarea = document.createElement("textarea"); textarea.dataset.field = "options"; textarea.value = field.options.join("\n");
      label.append(textarea); row.append(label);
    }
    custom.append(row);
  });
  updateTicketEditor();
}

function updateTicketEditor(): void {
  const defaultTicket = el<HTMLInputElement>("ticket-default").checked;
  el<HTMLTextAreaElement>("ticket-template").disabled = defaultTicket;
  el<HTMLButtonElement>("ticket-insert").disabled = defaultTicket;
  const select = el<HTMLSelectElement>("ticket-field"); const selectedField = select.value;
  select.replaceChildren(...ticketFields(profileDraft).map(field => {
    const option = document.createElement("option"); option.value = field.id; option.textContent = field.label; return option;
  }));
  if ([...select.options].some(option => option.value === selectedField)) select.value = selectedField;
  try {
    const profile = validateProfile(profileDraft, state.profile, graphicPreviewCache);
    el("ticket-preview").textContent = profileFlip(state.coins[0] ?? blankCoin(), profile);
  } catch (error) {
    el("ticket-preview").textContent = error instanceof Error ? error.message : String(error);
  }
  designer.render();
}

function renderFlipPreview(textId: string, visualId: string, coin: CoinInput & { stockNumber?: string }): void {
  const layout = state.profile.ticketLayout;
  const visual = el(visualId);
  el(textId).textContent = profileFlip(coin, state.profile);
  el(textId).hidden = Boolean(layout?.enabled);
  visual.hidden = !layout?.enabled;
  visual.replaceChildren();
  if (!layout?.enabled) return;
  const scale = Math.min(180 / layout.widthIn, 180 / layout.heightIn);
  for (const side of layout.backEnabled ? ["front", "back"] as const : ["front"] as const) {
    const wrapper = document.createElement("div");
    const label = document.createElement("p"); label.textContent = side === "front" ? "Front" : "Back";
    wrapper.append(label, ticketFace(state.profile, coin, layout, side, { pixelsPerInch: scale }));
    visual.append(wrapper);
  }
}
function pricingText(coin: CoinInput): string {
  const cost = costOf(coin);
  if (cost === null) return "Pricing unavailable until all purchase costs are entered. Enter 0 for costs that do not apply.";
  let gross: number;
  try { gross = suggestedPrice(coin); }
  catch (error) { return `Pricing unavailable: ${error instanceof Error ? error.message : String(error)}`; }
  const fee = calculatedFee(gross, coin);
  const net = gross + (coin.estimatedShippingIncome ?? 0) - fee - (coin.estimatedSaleCosts ?? 0);
  return `Suggested listing: ${currency(gross)}\nEstimated fee: ${currency(fee)} | Net: ${currency(net)}\nAll-in purchase cost: ${currency(cost)}\nDesired profit: ${currency(targetProfit(cost, coin.desiredProfitBps ?? 1000))}\nEstimated profit: ${currency(net - cost)}`;
}
function preview(): void {
  try {
    const coin = coinValue();
    renderFlipPreview("flip-preview", "flip-visual-preview", { ...coin, stockNumber: selected?.stockNumber });
    el("pricing-preview").textContent = pricingText(coin);
  } catch (error) {
    el("pricing-preview").textContent = error instanceof Error ? error.message : String(error);
    el("flip-preview").textContent = "Complete required fields to preview the flip.";
    el("flip-preview").hidden = false;
    el("flip-visual-preview").hidden = true;
  }
}
function salePreview(): void {
  try {
    const sale = saleValue();
    const fee = sale.actualFee ?? calculatedFee(sale.grossPrice, sale);
    const net = sale.grossPrice + (sale.shippingIncome ?? 0) - fee - sale.otherCosts;
    const cost = selected ? costOf(selected) : null;
    el("sale-preview").textContent = `Fee: ${currency(fee)} | Net: ${currency(net)}\nRealized profit: ${cost === null || !selected ? "Unavailable: purchase costs incomplete" : currency(net - cost + returnedProfit(selected))}`;
  } catch (error) { el("sale-preview").textContent = error instanceof Error ? error.message : String(error); }
}

function show(view: "inventory" | "editor" | "settings" | "profile"): void {
  currentView = view;
  for (const name of ["inventory", "editor", "settings", "profile"]) el(`${name}-view`).hidden = name !== view;
  el("page-title").textContent = view === "inventory" ? "Inventory" : view === "settings" ? "Platform & settings" : view === "profile" ? "Profile & ticket" : selected ? selected.stockNumber : "New auction purchase";
  el("inventory-nav").classList.toggle("active", view === "inventory");
  el("new-nav").classList.toggle("active", view === "editor");
  el("settings-nav").classList.toggle("active", view === "settings");
  el("profile-nav").classList.toggle("active", view === "profile");
}

function applyPlatformLabels(): void {
  if (state.platform !== "webdemo") return;
  el("backup-btn").textContent = "Download data copy";
  el("backup-help").textContent = "Downloads a JSON data copy of settings, coins and sales. Photos and invoices are not included in the copy and stay in this browser only.";
}
async function refresh(): Promise<void> {
  state = unwrap(await window.desk.snapshot());
  applyPlatformLabels();
  renderInventory();
  el("data-path").textContent = state.platform === "webdemo" ? `Data: ${state.dataPath}` : `Data folder: ${state.dataPath}`;
}
function renderInventory(): void {
  const unsold = state.coins.filter(c => c.status === "Received" || c.status === "Listed");
  const awaiting = state.coins.filter(c => c.status === "Purchased" || c.status === "Shipped");
  const sold = state.coins.filter(c => c.sale);
  const stockCosts = unsold.map(costOf);
  const soldCosts = sold.map(costOf);
  const stats = [
    ["Coins in stock", String(unsold.length)],
    ["Awaiting receipt", String(awaiting.length)],
    ["Stock at cost", stockCosts.some(cost => cost === null) ? "Incomplete" : currency(stockCosts.reduce<number>((sum, cost) => sum + (cost ?? 0), 0))],
    ["Realized profit", soldCosts.some(cost => cost === null) ? "Incomplete" : currency(state.coins.reduce((sum, c) => sum + returnedProfit(c) + (c.sale ? c.sale.net - (costOf(c) ?? 0) : 0), 0))]
  ];
  el("summary").replaceChildren(...stats.map(([title, value]) => {
    const node = document.createElement("div"); node.className = "stat";
    const label = document.createElement("span"); label.textContent = title ?? "";
    const number = document.createElement("strong"); number.textContent = value ?? ""; node.append(label, number); return node;
  }));
  const query = el<HTMLInputElement>("search").value.toLowerCase().trim();
  const status = el<HTMLSelectElement>("status-filter").value;
  const coins = state.coins.filter(c => (!status || c.status === status) &&
    [c.stockNumber, c.name, c.title, c.series, c.catalogRef, c.source, c.auctionLot, c.grade, c.provenance, c.location,
      ...Object.values(c.customValues ?? {}), c.sale?.customerName, c.sale?.customerContact,
      ...c.saleHistory.flatMap(event => event.kind === "return" ? [event.sale.customerName, event.sale.customerContact] : [event.previous.customerName, event.previous.customerContact])].join(" ").toLowerCase().includes(query));
  const rows = el("inventory-rows"); rows.replaceChildren();
  el("empty").hidden = coins.length > 0;
  el("empty").textContent = state.coins.length ? "No coins match your search or status filter." : "Your next coin starts here. Add an auction purchase, then record its receipt and sale.";
  for (const coin of coins) {
    const tr = document.createElement("tr");
    const nameCell = document.createElement("td");
    const button = document.createElement("button"); button.className = "coin-link";
    button.textContent = `${coin.stockNumber}  ${coin.name}`;
    button.addEventListener("click", () => { void run(() => edit(coin)); });
    const desc = document.createElement("small"); desc.textContent = [coin.denomination, coin.dateStruck, coin.catalogRef].filter(Boolean).join(" / ");
    nameCell.append(button, desc); tr.append(nameCell);
    const statusCell = document.createElement("td"); const badge = document.createElement("span");
    badge.textContent = coin.status; badge.className = `badge${coin.status === "Sold" ? " sold" : ""}`; statusCell.append(badge); tr.append(statusCell);
    const cost = costOf(coin);
    let gross: number | null = null;
    let pricingError = "Unavailable";
    if (cost !== null && !coin.sale) {
      try { gross = suggestedPrice(coin); }
      catch (error) { pricingError = error instanceof Error ? error.message : String(error); }
    }
    const net = coin.sale ? coin.sale.net : gross === null ? null : gross + (coin.estimatedShippingIncome ?? 0) - calculatedFee(gross, coin) - (coin.estimatedSaleCosts ?? 0);
    const profit = cost === null || net === null ? null : net - cost + returnedProfit(coin);
    for (const value of [cost === null ? "Incomplete" : currency(cost), coin.sale ? currency(coin.sale.grossPrice) + " sold" : gross === null ? pricingError : currency(gross),
      profit === null ? "Unavailable" : currency(profit)]) {
      const td = document.createElement("td"); td.textContent = value; tr.append(td);
    }
    rows.append(tr);
  }
}

function returnedProfit(coin: Coin): number {
  return coin.saleHistory.reduce((sum, event) => event.kind === "return"
    ? sum + event.sale.net - event.details.refund + event.details.feesRecovered - event.details.returnCosts : sum, 0);
}

function saleHistoryText(sale: SaleInput & { fee: number; net: number }): string {
  return `${sale.soldDate} / ${sale.platform}\nSold: ${currency(sale.grossPrice)} | Fee: ${currency(sale.fee)}\n${feeDetails(sale)}\nShipping income: ${currency(sale.shippingIncome ?? 0)} | Other costs: ${currency(sale.otherCosts)} | Net: ${currency(sale.net)}\nCustomer: ${sale.customerName || "Not recorded"}\n${sale.customerContact}\n${sale.notes}`;
}

function blankCoin(): CoinInput {
  return {
    name: "", title: "", series: "misc", confidence: "?", dateStruck: "", mint: "", mintmark: "", obverse: "", reverse: "",
    diameter: "", weight: "", dieAxis: "", denomination: "", catalogRef: "", notes: "", source: "", auctionLot: "",
    acquiredDate: today(), receivedDate: "", status: "Purchased",
    desiredNet: 0, desiredProfitBps: 1000, estimatedSaleCosts: 0, estimatedShippingIncome: 0,
    platform: state.settings.platform, feeBps: state.settings.feeBps, fixedFee: state.settings.fixedFee,
    processingBps: state.settings.processingBps ?? 0, buyerShipping: 0, buyerTax: 0
  };
}
async function edit(coin: Coin | null): Promise<void> {
  dirty = false;
  selected = coin;
  const value = coin ?? blankCoin();
  const configured = state.profile.builtins.filter(field => field.visible).map(field => {
    const definition = BUILTIN_FIELDS.find(item => item.name === field.id);
    if (!definition) throw new Error("Unknown profile field.");
    return { ...definition, label: field.label };
  });
  fields("coin-fields", configured.filter(f => f.group === "coin"), value);
  appendCustomFields(value);
  fields("purchase-fields", configured.filter(f => f.group === "purchase").map(f => f.name === "status" && coin?.status === "Sold" ? { ...f, options: ["Sold"] } : f), value);
  fields("pricing-fields", configured.filter(f => f.group === "pricing"), value);
  el<HTMLSelectElement>("coin-platform-preset").value = "";
  const locked = coin?.status === "Sold";
  for (const input of el("coin-form").querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")) input.disabled = locked;
  el("save-coin").hidden = locked;
  el("ship-btn").hidden = !coin || coin.status !== "Purchased";
  el("receive-btn").hidden = !coin || (coin.status !== "Purchased" && coin.status !== "Shipped");
  el("sell-btn").hidden = !coin || locked || coin.status === "Purchased" || coin.status === "Shipped";
  el("stock-label").textContent = coin?.stockNumber ?? "Number assigned on confirmed save";
  if (locked && coin) {
    renderFlipPreview("flip-preview", "flip-visual-preview", coin);
    el("pricing-preview").textContent = pricingText(coin);
  } else preview();
  show("editor");
  const saleDetail = el("sale-detail");
  saleDetail.hidden = !coin?.sale && !coin?.saleHistory.length;
  if (coin && !saleDetail.hidden) {
    saleDetail.replaceChildren();
    if (coin.sale) {
      const heading = document.createElement("h3"); heading.textContent = "Completed sale";
      const details = document.createElement("p"); details.className = "path";
      const cost = costOf(coin);
      details.textContent = `${saleHistoryText(coin.sale)}\nRealized profit (including returns): ${cost === null ? "Unavailable: purchase costs incomplete" : currency(coin.sale.net - cost + returnedProfit(coin))}`;
      const correct = document.createElement("button"); correct.type = "button"; correct.id = "correct-sale"; correct.textContent = "Correct sale";
      const returned = document.createElement("button"); returned.type = "button"; returned.id = "return-sale"; returned.textContent = "Record customer return";
      saleDetail.append(heading, details, correct, returned);
    }
    if (coin.saleHistory.length) {
      const heading = document.createElement("h3"); heading.textContent = "Sale history";
      saleDetail.append(heading);
      for (const event of coin.saleHistory) {
        const detail = document.createElement("p"); detail.className = "path";
        detail.textContent = event.kind === "correction"
          ? `Correction recorded ${event.recordedAt}\nReason: ${event.reason}\nPrevious sale:\n${saleHistoryText(event.previous)}`
          : `Returned ${event.details.returnedDate} (recorded ${event.recordedAt})\nRefund: ${currency(event.details.refund)} | Fees recovered: ${currency(event.details.feesRecovered)} | Return costs: ${currency(event.details.returnCosts)}\nReason: ${event.details.reason}\nReturned sale:\n${saleHistoryText(event.sale)}`;
        saleDetail.append(detail);
      }
    }
  }
  await renderAttachments();
}
async function renderAttachments(): Promise<void> {
  const generation = ++photoGeneration;
  const target = el("attachments"); target.replaceChildren();
  for (const button of el("attachment-actions").querySelectorAll<HTMLButtonElement>("button")) button.disabled = !selected;
  el("attachment-help").textContent = selected ? "Files are copied into app storage. Choose obverse / reverse yourself. Maximum 20 MB each." : "Save the coin before adding files. Photos are optional.";
  if (!selected) return;
  for (const attachment of state.attachments.filter(a => a.coinId === selected?.id)) {
    const node = document.createElement("div"); node.className = "attachment";
    const button = document.createElement("button"); button.textContent = `${attachment.kind}: ${attachment.originalName}`;
    button.addEventListener("click", () => { void run(async () => { unwrap(await window.desk.openAttachment(attachment.id)); }); });
    node.append(button); target.append(node);
    if (attachment.mime.startsWith("image/")) {
      const result = await window.desk.photo(attachment.id);
      if (generation !== photoGeneration) return;
      if (!result.ok) { notify(result.error, true); continue; }
      const image = document.createElement("img"); image.alt = `${attachment.kind} photo for ${selected.stockNumber}`; image.src = result.value;
      image.addEventListener("error", () => notify(`Unable to decode photo: ${attachment.originalName}`, true), { once: true });
      node.prepend(image);
    }
  }
}

function canLeave(): boolean {
  const subject = currentView === "profile" ? "profile" : currentView === "settings" ? "settings" : "coin";
  return !dirty || window.confirm(`Discard unsaved ${subject} changes?`);
}

function setupTheme(): void {
  const toggle = el<HTMLButtonElement>("theme-toggle");
  const apply = (dark: boolean) => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    toggle.setAttribute("aria-pressed", String(dark));
  };
  try { apply(localStorage.getItem("coin-dealer-theme") === "dark"); }
  catch { apply(false); notify("Unable to load the appearance preference; using light mode.", true); }
  toggle.addEventListener("click", () => {
    const dark = toggle.getAttribute("aria-pressed") !== "true";
    apply(dark);
    try { localStorage.setItem("coin-dealer-theme", dark ? "dark" : "light"); }
    catch { notify("Unable to save the appearance preference; it may be lost when the app closes.", true); }
  });
}

export function startRenderer(): void {
setupTheme();
designer = new TicketDesigner({
  profile: () => profileDraft,
  coin: () => state.coins[0] ?? blankCoin(),
  changed: () => { dirty = true; },
  error: message => notify(message, true),
  run: action => { void run(action); }
}, graphicPreviewCache);
click("inventory-nav", () => { if (canLeave()) { dirty = false; show("inventory"); } });
click("new-nav", () => { if (canLeave()) return edit(null); });
click("add-btn", () => edit(null));
click("cancel-edit", () => { if (canLeave()) { dirty = false; show("inventory"); } });
click("ship-btn", () => {
  const form = el<HTMLFormElement>("coin-form");
  const status = form.querySelector<HTMLSelectElement>('[name="status"]');
  if (!status) throw new Error("Missing inventory status.");
  status.value = "Shipped";
  const date = form.querySelector<HTMLInputElement>('[name="shippedDate"]');
  if (date && !date.value) date.value = today();
  dirty = true;
  preview();
  notify("Shipping details are a draft. Review and save the coin.");
});
click("receive-btn", () => {
  const form = el<HTMLFormElement>("coin-form");
  const status = form.querySelector<HTMLSelectElement>('[name="status"]');
  const receipt = form.querySelector<HTMLInputElement>('[name="receivedDate"]');
  if (!status || !receipt) throw new Error("Missing receipt fields.");
  status.value = "Received";
  if (!receipt.value) receipt.value = today();
  dirty = true;
  preview();
  notify("Receipt is a draft. Review and save the coin.");
});
click("profile-nav", () => {
  if (!canLeave()) return;
  dirty = false;
  profileDraft = structuredClone(state.profile);
  el<HTMLInputElement>("ticket-default").checked = profileDraft.ticketTemplate === null;
  el<HTMLTextAreaElement>("ticket-template").value = profileDraft.ticketTemplate ?? "{{name}}, {{title}}\n{{dateStruck}}\n{{mint}}\nOBV: {{obverse}}\nREV: {{reverse}}\n{{denomination}}\n{{catalogRef}}";
  show("profile");
  renderProfile();
});
click("settings-nav", () => {
  if (!canLeave()) return;
  dirty = false;
  fields("settings-fields", [{ name: "currency", label: "Currency code (two-decimal currencies, e.g. USD)", required: true }, ...pricingFields.filter(f => ["platform", "feeBps", "fixedFee", "processingBps"].includes(f.name))], state.settings);
  el<HTMLSelectElement>("settings-platform-preset").value = "";
  show("settings");
});
el("profile-form").addEventListener("input", () => {
  dirty = true;
  readProfileDraft();
  updateTicketEditor();
});
for (const [selectId, formId] of [["settings-platform-preset", "settings-form"], ["coin-platform-preset", "coin-form"], ["sale-platform-preset", "sale-form"]] as const) {
  el<HTMLSelectElement>(selectId).addEventListener("change", () => { void run(() => applyPlatformPreset(selectId, formId)); });
}
el("profile-form").addEventListener("change", () => {
  dirty = true;
  readProfileDraft();
  updateTicketEditor();
});
click("profile-add", () => {
  readProfileDraft();
  const type = el<HTMLSelectElement>("profile-add-type").value;
  if (type !== "text" && type !== "textarea" && type !== "date" && type !== "number" && type !== "dropdown")
    throw new Error("Invalid custom field type.");
  profileDraft.customFields.push({ id: `custom-${crypto.randomUUID()}`, label: "New field", type: type satisfies CustomFieldType,
    visible: true, public: false, options: type === "dropdown" ? ["Option 1"] : [] });
  dirty = true;
  renderProfile();
});
click("ticket-insert", () => {
  const input = el<HTMLTextAreaElement>("ticket-template");
  const field = el<HTMLSelectElement>("ticket-field").value;
  if (!field) throw new Error("Choose a public field.");
  input.setRangeText(`{{${field}}}`, input.selectionStart, input.selectionEnd, "end");
  input.focus();
  dirty = true;
  readProfileDraft();
  updateTicketEditor();
});
el("profile-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    readProfileDraft();
    const profile = validateProfile(profileDraft, state.profile);
    unwrap(await window.desk.saveProfile(profile));
    dirty = false;
    await refresh();
    profileDraft = structuredClone(state.profile);
    renderProfile();
    notify("Profile and ticket saved.");
  });
});
click("backup-btn", async () => { const folder = unwrap(await window.desk.backup()); if (folder) notify(state.platform === "webdemo" ? `Data copy downloaded: ${folder}` : `Verified backup saved: ${folder}`); });
click("export-btn", async () => { const file = unwrap(await window.desk.exportInventory()); if (file) notify(`Private inventory exported: ${file}`); });
click("print-flip", async () => {
  const coin = selected?.status === "Sold" ? selected : { ...coinValue(), stockNumber: selected?.stockNumber };
  const layout = state.profile.ticketLayout;
  if (!layout?.enabled) { window.print(); return; }
  const root = el("ticket-print-root");
  root.replaceChildren(createPrintPages(state.profile, coin, layout));
  const cleanup = () => {
    window.removeEventListener("afterprint", cleanup);
    document.body.classList.remove("printing-visual");
    root.replaceChildren();
  };
  try {
    await assertPrintReady(root);
    document.body.classList.add("printing-visual");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
  } catch (error) { cleanup(); throw error; }
});
el("search").addEventListener("input", renderInventory);
el("status-filter").addEventListener("change", renderInventory);
el("coin-form").addEventListener("input", () => { dirty = true; preview(); });
el("coin-form").addEventListener("change", () => { dirty = true; preview(); });
el("settings-form").addEventListener("input", () => { dirty = true; });
el("settings-form").addEventListener("change", () => { dirty = true; });
window.addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });
el("coin-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(() => {
    pendingCoin = coinValue();
    el("review-description").textContent = `${selected ? `Save changes to ${selected.stockNumber}?` : "Create one permanent stock record for this physical coin?"}\nStatus: ${pendingCoin.status} | Confidence: ${pendingCoin.confidence}\nSource: ${pendingCoin.source || "Not recorded"} | Lot: ${pendingCoin.auctionLot || "Not recorded"}\nPurchased: ${pendingCoin.acquiredDate} | Received: ${pendingCoin.receivedDate || "Not yet received"}`;
    renderFlipPreview("review-flip", "review-visual", { ...pendingCoin, stockNumber: selected?.stockNumber });
    el("review-pricing").textContent = pricingText(pendingCoin);
    el<HTMLDialogElement>("review-dialog").showModal();
  });
});
click("review-cancel", () => { pendingCoin = null; el<HTMLDialogElement>("review-dialog").close(); });
click("review-confirm", async () => {
  if (!pendingCoin) throw new Error("No coin draft to confirm.");
  const coin = unwrap(await window.desk.saveCoin(selected?.id ?? null, pendingCoin));
  pendingCoin = null;
  el<HTMLDialogElement>("review-dialog").close();
  await refresh(); await edit(coin); notify(`${coin.stockNumber} saved and verified.`);
});
el("settings-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    unwrap(await window.desk.saveSettings(validateSettings(formValues("settings-form", ["fixedFee"]))));
    dirty = false;
    await refresh(); notify("Default platform settings saved. Existing coin prices are unchanged.");
  });
});
for (const button of el("attachment-actions").querySelectorAll<HTMLButtonElement>("button")) {
  button.addEventListener("click", () => { void run(async () => {
    if (!selected) throw new Error("Save the coin first.");
    const kind = button.dataset.kind;
    if (kind !== "obverse" && kind !== "reverse" && kind !== "invoice" && kind !== "other") throw new Error("Invalid attachment kind.");
    if (unwrap(await window.desk.addAttachment(selected.id, kind))) {
      await refresh(); await renderAttachments(); notify("Attachment copied into local storage.");
    }
  }); });
}
function openSale(mode: "new" | "correction"): void {
  if (dirty) throw new Error("Save your coin changes before recording a sale.");
  if (!selected) throw new Error("Select a saved coin.");
  if (mode === "correction" && !selected.sale) throw new Error("No completed sale to correct.");
  saleMode = mode;
  correctionReason = "";
  el("sale-title").textContent = mode === "new" ? "Record completed sale" : "Correct completed sale";
  fields("sale-fields", dialogFields("sale"), mode === "correction" && selected.sale ? {
    ...selected.sale, shippingIncome: selected.sale.shippingIncome ?? 0
  } : {
    soldDate: today(),
    platform: selected.platform, feeBps: selected.feeBps, fixedFee: selected.fixedFee,
    processingBps: selected.processingBps ?? 0, buyerShipping: selected.buyerShipping ?? 0, buyerTax: selected.buyerTax ?? 0,
    customerName: "", customerContact: "", notes: ""
  });
  salePreview(); el<HTMLDialogElement>("sale-dialog").showModal();
}
click("sell-btn", () => openSale("new"));
el("sale-detail").addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) return;
  if (target.id === "correct-sale") void run(() => openSale("correction"));
  if (target.id === "return-sale") void run(openReturn);
});
function openReturn(): void {
  if (!selected?.sale) throw new Error("No completed sale to return.");
  fields("return-fields", dialogFields("return"), { returnedDate: today() });
  el<HTMLDialogElement>("return-dialog").showModal();
}
click("return-cancel", () => el<HTMLDialogElement>("return-dialog").close());
el("return-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    el("return-fields").querySelector('[role="alert"]')?.remove();
    try {
      if (!selected?.sale) throw new Error("No completed sale to return.");
      const form = new FormData(el<HTMLFormElement>("return-form"));
      const returnedDate = form.get("returnedDate");
      const reason = form.get("reason");
      if (typeof returnedDate !== "string" || typeof reason !== "string") throw new Error("Complete the return details.");
      const input = { returnedDate, reason, refund: amount(form.get("refund"), "Refund"),
        feesRecovered: amount(form.get("feesRecovered"), "Fees recovered"), returnCosts: amount(form.get("returnCosts"), "Return costs") };
      if (!window.confirm(`Return ${selected.stockNumber} to stock? Refund: ${currency(input.refund)}. The sale and return will be retained.`)) return;
      const coin = unwrap(await window.desk.returnSale(selected.id, input));
      el<HTMLDialogElement>("return-dialog").close();
      await refresh(); await edit(coin); notify(`${coin.stockNumber} returned to stock.`);
    } catch (error) {
      if (!el<HTMLDialogElement>("return-dialog").open) throw error;
      const alert = document.createElement("p");
      alert.className = "error";
      alert.setAttribute("role", "alert");
      alert.textContent = error instanceof Error ? error.message : String(error);
      el("return-fields").append(alert);
    }
  });
});
click("sale-cancel", () => el<HTMLDialogElement>("sale-dialog").close());
el("sale-form").addEventListener("input", salePreview);
el("sale-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(() => {
    pendingSale = saleValue();
    if (!selected) throw new Error("Select a saved coin.");
    const reason = new FormData(el<HTMLFormElement>("sale-form")).get("correctionReason");
    correctionReason = typeof reason === "string" ? reason.trim() : "";
    if (saleMode === "correction" && !correctionReason) throw new Error("Enter a reason for the correction.");
    const fee = pendingSale.actualFee ?? calculatedFee(pendingSale.grossPrice, pendingSale);
    el("sale-confirm-description").textContent = `${selected.stockNumber} / ${pendingSale.soldDate}\nGross: ${currency(pendingSale.grossPrice)} | Fee: ${currency(fee)}\n${feeDetails(pendingSale)}\nShipping income: ${currency(pendingSale.shippingIncome ?? 0)} | Other costs: ${currency(pendingSale.otherCosts)}\nNet after other costs: ${currency(pendingSale.grossPrice + (pendingSale.shippingIncome ?? 0) - fee - pendingSale.otherCosts)}\nCustomer: ${pendingSale.customerName || "Not recorded"}\n${saleMode === "new" ? "This marks the coin Sold." : `Correction reason: ${correctionReason}. The previous sale remains in history.`}`;
    el<HTMLDialogElement>("sale-confirm-dialog").showModal();
  });
});
click("sale-confirm-cancel", () => el<HTMLDialogElement>("sale-confirm-dialog").close());
click("sale-confirm-save", async () => {
  if (!selected || !pendingSale) throw new Error("No sale to confirm.");
  const coin = unwrap(await (saleMode === "new" ? window.desk.sellCoin(selected.id, pendingSale)
    : window.desk.correctSale(selected.id, pendingSale, correctionReason)));
  pendingSale = null;
  el<HTMLDialogElement>("sale-confirm-dialog").close(); el<HTMLDialogElement>("sale-dialog").close();
  await refresh(); await edit(coin); notify(`${coin.stockNumber} marked Sold; sale saved and verified.`);
});
void run(refresh);
}

export async function reload(): Promise<void> {
  await refresh();
}
