import { costOf, feeFor, flipFor, listingPrice, validateCoin, validateSale, validateSettings } from "../domain";
import { Coin, CoinInput, DeskAPI, Result, SaleInput, SERIES, Snapshot } from "../types";

declare global { interface Window { desk: DeskAPI } }
let state: Snapshot;
let selected: Coin | null = null;
let pendingCoin: CoinInput | null = null;
let pendingSale: SaleInput | null = null;
let busy = false;
let dirty = false;
let photoGeneration = 0;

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
  return value;
}
const coinMoney = ["purchasePrice", "buyerPremium", "shipping", "tax", "desiredNet", "fixedFee"];
function coinValue(): CoinInput { return validateCoin(formValues("coin-form", coinMoney)); }
function saleValue(): SaleInput { return validateSale(formValues("sale-form", ["grossPrice", "fixedFee", "otherCosts"])); }

interface Field {
  name: string; label: string; type?: "date" | "money" | "percent" | "textarea"; options?: readonly string[]; required?: boolean; wide?: boolean;
}
const coinFields: Field[] = [
  { name: "name", label: "Name / authority *", required: true }, { name: "title", label: "Rank / type *", required: true },
  { name: "series", label: "Series", options: SERIES }, { name: "confidence", label: "Attribution confidence", options: ["High", "Medium", "Low", "?"] },
  { name: "dateStruck", label: "Issue date (not reign span)" }, { name: "denomination", label: "Denomination" },
  { name: "mint", label: "Mint" }, { name: "mintmark", label: "Mintmark" },
  { name: "obverse", label: "Obverse legend / type", type: "textarea" }, { name: "reverse", label: "Reverse legend / type", type: "textarea" },
  { name: "diameter", label: "Diameter (mm)" }, { name: "weight", label: "Weight (g)" },
  { name: "dieAxis", label: "Die axis (e.g. 6H)" }, { name: "catalogRef", label: "Primary catalog reference" },
  { name: "notes", label: "Private notes / alternatives / secondary references", type: "textarea", wide: true }
];
const purchaseFields: Field[] = [
  { name: "source", label: "Auction house / purchase source" }, { name: "auctionLot", label: "Auction lot / invoice reference" },
  { name: "acquiredDate", label: "Purchase date *", type: "date", required: true }, { name: "receivedDate", label: "Receipt date", type: "date" },
  { name: "status", label: "Inventory status", options: ["Purchased", "Received", "Listed"] },
  { name: "purchasePrice", label: "Hammer / purchase price", type: "money" }, { name: "buyerPremium", label: "Buyer premium (amount)", type: "money" },
  { name: "shipping", label: "Purchase shipping", type: "money" }, { name: "tax", label: "Purchase tax", type: "money" }
];
const pricingFields: Field[] = [
  { name: "desiredNet", label: "Desired net proceeds", type: "money" }, { name: "platform", label: "Sale platform *", required: true },
  { name: "feeBps", label: "Platform fee (%)", type: "percent" }, { name: "fixedFee", label: "Fixed platform fee", type: "money" }
];
const saleFields: Field[] = [
  { name: "soldDate", label: "Sale date *", type: "date", required: true }, { name: "grossPrice", label: "Actual gross price sold", type: "money" },
  { name: "platform", label: "Actual sale platform *", required: true }, { name: "feeBps", label: "Actual platform fee (%)", type: "percent" },
  { name: "fixedFee", label: "Fixed platform fee", type: "money" }, { name: "otherCosts", label: "Other sale costs (shipping, etc.)", type: "money" },
  { name: "customerName", label: "Customer name (optional)" }, { name: "customerContact", label: "Contact / address (optional)", type: "textarea" },
  { name: "notes", label: "Private sale notes", type: "textarea", wide: true }
];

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
    input.value = (field.type === "money" || field.type === "percent") ? (Number(value ?? 0) / 100).toFixed(2) : String(value ?? "");
    label.append(input); target.append(label);
  }
}
function pricingText(coin: CoinInput): string {
  const gross = listingPrice(coin.desiredNet, coin.feeBps, coin.fixedFee);
  const fee = feeFor(gross, coin.feeBps, coin.fixedFee);
  return `Suggested listing: ${currency(gross)}\nEstimated fee: ${currency(fee)} | Net: ${currency(gross - fee)}\nAll-in purchase cost: ${currency(costOf(coin))}\nTarget profit: ${currency(gross - fee - costOf(coin))}`;
}
function preview(): void {
  try {
    const coin = coinValue();
    el("flip-preview").textContent = flipFor(coin);
    el("pricing-preview").textContent = pricingText(coin);
  } catch (error) {
    el("pricing-preview").textContent = error instanceof Error ? error.message : String(error);
    el("flip-preview").textContent = "Complete required fields to preview the flip.";
  }
}
function salePreview(): void {
  try {
    const sale = saleValue();
    const fee = feeFor(sale.grossPrice, sale.feeBps, sale.fixedFee);
    el("sale-preview").textContent = `Fee: ${currency(fee)} | Net: ${currency(sale.grossPrice - fee - sale.otherCosts)}\nRealized profit: ${currency(sale.grossPrice - fee - sale.otherCosts - (selected ? costOf(selected) : 0))}`;
  } catch (error) { el("sale-preview").textContent = error instanceof Error ? error.message : String(error); }
}

function show(view: "inventory" | "editor" | "settings"): void {
  for (const name of ["inventory", "editor", "settings"]) el(`${name}-view`).hidden = name !== view;
  el("page-title").textContent = view === "inventory" ? "Inventory" : view === "settings" ? "Platform & settings" : selected ? selected.stockNumber : "New auction purchase";
  el("inventory-nav").classList.toggle("active", view === "inventory");
  el("new-nav").classList.toggle("active", view === "editor");
  el("settings-nav").classList.toggle("active", view === "settings");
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
  const unsold = state.coins.filter(c => c.status !== "Sold");
  const sold = state.coins.filter(c => c.sale);
  const stats = [
    ["Coins in stock", String(unsold.length)],
    ["Awaiting receipt", String(unsold.filter(c => c.status === "Purchased").length)],
    ["Stock at cost", currency(unsold.reduce((sum, c) => sum + costOf(c), 0))],
    ["Realized profit", currency(sold.reduce((sum, c) => sum + (c.sale?.net ?? 0) - costOf(c), 0))]
  ];
  el("summary").replaceChildren(...stats.map(([title, value]) => {
    const node = document.createElement("div"); node.className = "stat";
    const label = document.createElement("span"); label.textContent = title ?? "";
    const number = document.createElement("strong"); number.textContent = value ?? ""; node.append(label, number); return node;
  }));
  const query = el<HTMLInputElement>("search").value.toLowerCase().trim();
  const status = el<HTMLSelectElement>("status-filter").value;
  const coins = state.coins.filter(c => (!status || c.status === status) &&
    [c.stockNumber, c.name, c.title, c.series, c.catalogRef, c.source, c.auctionLot].join(" ").toLowerCase().includes(query));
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
    const gross = listingPrice(coin.desiredNet, coin.feeBps, coin.fixedFee);
    for (const value of [currency(costOf(coin)), coin.sale ? currency(coin.sale.grossPrice) + " sold" : currency(gross),
      currency((coin.sale ? coin.sale.net : gross - feeFor(gross, coin.feeBps, coin.fixedFee)) - costOf(coin))]) {
      const td = document.createElement("td"); td.textContent = value; tr.append(td);
    }
    rows.append(tr);
  }
}

function blankCoin(): CoinInput {
  return {
    name: "", title: "", series: "misc", confidence: "?", dateStruck: "", mint: "", mintmark: "", obverse: "", reverse: "",
    diameter: "", weight: "", dieAxis: "", denomination: "", catalogRef: "", notes: "", source: "", auctionLot: "",
    acquiredDate: today(), receivedDate: "", status: "Purchased", purchasePrice: 0, buyerPremium: 0, shipping: 0, tax: 0,
    desiredNet: 0, platform: state.settings.platform, feeBps: state.settings.feeBps, fixedFee: state.settings.fixedFee
  };
}
async function edit(coin: Coin | null): Promise<void> {
  dirty = false;
  selected = coin;
  const value = coin ?? blankCoin();
  fields("coin-fields", coinFields, value);
  fields("purchase-fields", purchaseFields.map(f => f.name === "status" && coin?.status === "Sold" ? { ...f, options: ["Sold"] } : f), value);
  fields("pricing-fields", pricingFields, value);
  const locked = coin?.status === "Sold";
  for (const input of el("coin-form").querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")) input.disabled = locked;
  el("save-coin").hidden = locked;
  el("sell-btn").hidden = !coin || locked || coin.status === "Purchased";
  el("stock-label").textContent = coin?.stockNumber ?? "Number assigned on confirmed save";
  if (locked && coin) {
    el("flip-preview").textContent = flipFor(coin);
    el("pricing-preview").textContent = pricingText(coin);
  } else preview();
  show("editor");
  const saleDetail = el("sale-detail");
  saleDetail.hidden = !coin?.sale;
  if (coin?.sale) {
    saleDetail.replaceChildren();
    const heading = document.createElement("h3"); heading.textContent = "Completed sale";
    const details = document.createElement("p"); details.className = "path";
    details.textContent = `${coin.sale.soldDate} / ${coin.sale.platform}\nSold: ${currency(coin.sale.grossPrice)} | Fee: ${currency(coin.sale.fee)}\nOther costs: ${currency(coin.sale.otherCosts)} | Net: ${currency(coin.sale.net)}\nRealized profit: ${currency(coin.sale.net - costOf(coin))}\nCustomer: ${coin.sale.customerName || "Not recorded"}\n${coin.sale.customerContact}\n${coin.sale.notes}`;
    saleDetail.append(heading, details);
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
  return !dirty || window.confirm("Discard unsaved coin changes?");
}
export function startRenderer(): void {
click("inventory-nav", () => { if (canLeave()) { dirty = false; show("inventory"); } });
click("new-nav", () => { if (canLeave()) return edit(null); });
click("add-btn", () => edit(null));
click("cancel-edit", () => { if (canLeave()) { dirty = false; show("inventory"); } });
click("settings-nav", () => {
  if (!canLeave()) return;
  dirty = false;
  fields("settings-fields", [{ name: "currency", label: "Currency code (two-decimal currencies, e.g. USD)", required: true }, ...pricingFields.filter(f => f.name !== "desiredNet")], state.settings);
  show("settings");
});
click("backup-btn", async () => { const folder = unwrap(await window.desk.backup()); if (folder) notify(state.platform === "webdemo" ? `Data copy downloaded: ${folder}` : `Verified backup saved: ${folder}`); });
click("export-btn", async () => { const file = unwrap(await window.desk.exportInventory()); if (file) notify(`Private inventory exported: ${file}`); });
click("print-flip", () => {
  if (!selected || selected.status !== "Sold") coinValue();
  window.print();
});
el("search").addEventListener("input", renderInventory);
el("status-filter").addEventListener("change", renderInventory);
el("coin-form").addEventListener("input", () => { dirty = true; preview(); });
el("coin-form").addEventListener("change", () => { dirty = true; preview(); });
window.addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });
el("coin-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(() => {
    pendingCoin = coinValue();
    el("review-description").textContent = `${selected ? `Save changes to ${selected.stockNumber}?` : "Create one permanent stock record for this physical coin?"}\nStatus: ${pendingCoin.status} | Confidence: ${pendingCoin.confidence}\nSource: ${pendingCoin.source || "Not recorded"} | Lot: ${pendingCoin.auctionLot || "Not recorded"}\nPurchased: ${pendingCoin.acquiredDate} | Received: ${pendingCoin.receivedDate || "Not yet received"}`;
    el("review-flip").textContent = flipFor(pendingCoin);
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
click("sell-btn", () => {
  if (dirty) throw new Error("Save your coin changes before recording a sale.");
  if (!selected) throw new Error("Select a saved coin.");
  fields("sale-fields", saleFields, {
    soldDate: today(), grossPrice: listingPrice(selected.desiredNet, selected.feeBps, selected.fixedFee),
    platform: selected.platform, feeBps: selected.feeBps, fixedFee: selected.fixedFee, otherCosts: 0,
    customerName: "", customerContact: "", notes: ""
  });
  salePreview(); el<HTMLDialogElement>("sale-dialog").showModal();
});
click("sale-cancel", () => el<HTMLDialogElement>("sale-dialog").close());
el("sale-form").addEventListener("input", salePreview);
el("sale-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(() => {
    pendingSale = saleValue();
    if (!selected) throw new Error("Select a saved coin.");
    const fee = feeFor(pendingSale.grossPrice, pendingSale.feeBps, pendingSale.fixedFee);
    el("sale-confirm-description").textContent = `${selected.stockNumber} / ${pendingSale.soldDate}\nGross: ${currency(pendingSale.grossPrice)} | Fee: ${currency(fee)}\nNet after other costs: ${currency(pendingSale.grossPrice - fee - pendingSale.otherCosts)}\nCustomer: ${pendingSale.customerName || "Not recorded"}\nThis marks the coin Sold and locks its record.`;
    el<HTMLDialogElement>("sale-confirm-dialog").showModal();
  });
});
click("sale-confirm-cancel", () => el<HTMLDialogElement>("sale-confirm-dialog").close());
click("sale-confirm-save", async () => {
  if (!selected || !pendingSale) throw new Error("No sale to confirm.");
  const coin = unwrap(await window.desk.sellCoin(selected.id, pendingSale));
  pendingSale = null;
  el<HTMLDialogElement>("sale-confirm-dialog").close(); el<HTMLDialogElement>("sale-dialog").close();
  await refresh(); await edit(coin); notify(`${coin.stockNumber} marked Sold; sale saved and verified.`);
});
void run(refresh);
}

export async function reload(): Promise<void> {
  await refresh();
}
