import { prepareAttachment } from "../desk-core";
import { ticketFields } from "../profile";
import { defaultTicketLayout, GraphicValidationCache, MAX_GRAPHIC_BYTES, validateTicketLayout } from "../ticket-layout";
import { CoinInput, Profile, TicketItem, TicketLayout } from "../types";
import { itemLabel, previewScale, ticketFace } from "./ticket-render";

type Side = "front" | "back";
interface Hooks {
  profile(): Profile;
  coin(): CoinInput & { stockNumber?: string };
  changed(): void;
  error(message: string): void;
  run(action: () => Promise<void>): void;
}

function node<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing ticket editor control: ${id}`);
  return element as T;
}
function input(id: string): HTMLInputElement { return node<HTMLInputElement>(id); }
function select(id: string): HTMLSelectElement { return node<HTMLSelectElement>(id); }
function textArea(id: string): HTMLTextAreaElement { return node<HTMLTextAreaElement>(id); }
function percent(value: number): string { return String(Math.round(value * 1000) / 10); }
function round(value: number): number { return Math.round(value * 10000) / 10000; }
function disableControls(id: string, disabled: boolean): void {
  for (const control of node<HTMLElement>(id).querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>("input, select, textarea, button"))
    control.disabled = disabled;
}

export class TicketDesigner {
  private side: Side = "front";
  private selectedId = "";
  private drag: { pointerId: number; x: number; y: number; rect: DOMRect; item: TicketItem; resize: boolean } | null = null;

  constructor(private readonly hooks: Hooks, private readonly graphicCache: GraphicValidationCache) {
    const form = node<HTMLElement>("layout-controls");
    form.addEventListener("input", event => event.stopPropagation());
    form.addEventListener("change", event => event.stopPropagation());
    input("layout-enable").addEventListener("input", event => event.stopPropagation());
    input("layout-enable").addEventListener("change", event => {
      event.stopPropagation();
      const profile = this.hooks.profile();
      if (input("layout-enable").checked && !profile.ticketLayout) profile.ticketLayout = defaultTicketLayout();
      if (profile.ticketLayout) profile.ticketLayout.enabled = input("layout-enable").checked;
      this.hooks.changed(); this.render();
    });
    for (const [id, key] of [["layout-width", "widthIn"], ["layout-height", "heightIn"], ["layout-safe", "safeIn"]] as const) {
      input(id).addEventListener("input", () => {
        const layout = this.layout();
        layout[key] = input(id).value === "" ? NaN : Number(input(id).value);
        this.hooks.changed(); this.draw();
      });
    }
    select("layout-paper").addEventListener("change", () => {
      const value = select("layout-paper").value;
      if (value !== "letter" && value !== "a4") return this.hooks.error("Invalid paper size.");
      this.layout().paper = value; this.hooks.changed(); this.draw();
    });
    select("layout-mode").addEventListener("change", () => {
      const value = select("layout-mode").value;
      if (value !== "single" && value !== "duplex" && value !== "foldable") return this.hooks.error("Invalid print mode.");
      const layout = this.layout();
      layout.mode = value;
      if (value !== "single") layout.backEnabled = true;
      this.hooks.changed(); this.render();
    });
    input("layout-back-enabled").addEventListener("change", () => {
      const layout = this.layout(); layout.backEnabled = input("layout-back-enabled").checked;
      if (!layout.backEnabled) { layout.mode = "single"; this.side = "front"; this.selectedId = ""; }
      this.hooks.changed(); this.render();
    });
    select("layout-side").addEventListener("change", () => {
      this.side = select("layout-side").value === "back" ? "back" : "front";
      this.selectedId = ""; this.render();
    });
    this.button("layout-add-template", () => this.add({ ...this.base(), type: "template", fontSize: 6 }));
    this.button("layout-add-text", () => this.add({ ...this.base(), type: "text", text: "{{name}}", fontSize: 8 }));
    this.button("graphic-add", () => {
      const graphicId = select("graphic-select").value;
      if (!graphicId) throw new Error("Import or select a graphic first.");
      this.add({ ...this.base(), type: "image", graphicId, fit: "contain" });
    });
    this.button("graphic-remove", () => {
      const layout = this.layout(); const id = select("graphic-select").value;
      if (!id) throw new Error("Select a graphic.");
      if ([...layout.front, ...layout.back].some(item => item.type === "image" && item.graphicId === id))
        throw new Error("Remove this graphic from both faces before removing it from the library.");
      layout.graphics = layout.graphics.filter(graphic => graphic.id !== id);
      this.hooks.changed(); this.render();
    });
    input("graphic-upload").addEventListener("change", () => {
      const file = input("graphic-upload").files?.[0];
      input("graphic-upload").value = "";
      if (file) this.hooks.run(() => this.importGraphic(file));
    });
    select("layout-item").addEventListener("change", () => { this.selectedId = select("layout-item").value; this.render(); });
    for (const [id, key] of [["item-x", "x"], ["item-y", "y"], ["item-width", "width"], ["item-height", "height"]] as const) {
      input(id).addEventListener("input", () => {
        const item = this.item();
        if (!item) return;
        item[key] = input(id).value === "" ? NaN : Number(input(id).value) / 100;
        this.hooks.changed(); this.draw();
      });
    }
    input("item-font").addEventListener("input", () => {
      const item = this.item();
      if (!item || item.type === "image") return;
      item.fontSize = input("item-font").value === "" ? NaN : Number(input("item-font").value);
      this.hooks.changed(); this.draw();
    });
    textArea("item-text").addEventListener("input", () => {
      const item = this.item();
      if (!item || item.type !== "text") return;
      item.text = textArea("item-text").value; this.hooks.changed(); this.draw();
    });
    select("item-fit").addEventListener("change", () => {
      const item = this.item(); const fit = select("item-fit").value;
      if (!item || item.type !== "image" || (fit !== "contain" && fit !== "cover")) return;
      item.fit = fit; this.hooks.changed(); this.draw();
    });
    this.button("item-insert", () => {
      const item = this.item(); const field = select("item-field").value; const control = textArea("item-text");
      if (!item || item.type !== "text" || !field) throw new Error("Select a text item and public field.");
      control.setRangeText(`{{${field}}}`, control.selectionStart, control.selectionEnd, "end");
      item.text = control.value; control.focus(); this.hooks.changed(); this.draw();
    });
    this.button("item-remove", () => {
      const layout = this.layout(); layout[this.side] = layout[this.side].filter(item => item.id !== this.selectedId);
      this.selectedId = ""; this.hooks.changed(); this.render();
    });
    this.button("item-backward", () => this.reorder(-1));
    this.button("item-forward", () => this.reorder(1));
    const canvas = node<HTMLElement>("layout-canvas");
    canvas.addEventListener("pointerdown", event => this.pointerDown(event));
    canvas.addEventListener("pointermove", event => this.pointerMove(event));
    canvas.addEventListener("pointerup", event => this.pointerUp(event));
    canvas.addEventListener("pointercancel", event => this.pointerUp(event));
  }

  private button(id: string, action: () => void): void {
    node<HTMLButtonElement>(id).addEventListener("click", () => {
      try { action(); } catch (error) { this.hooks.error(error instanceof Error ? error.message : String(error)); }
    });
  }

  private layout(): TicketLayout {
    const layout = this.hooks.profile().ticketLayout;
    if (!layout) throw new Error("Enable the visual ticket layout first.");
    return layout;
  }

  private item(): TicketItem | undefined {
    return this.layout()[this.side].find(item => item.id === this.selectedId);
  }

  private base(): { id: string; x: number; y: number; width: number; height: number } {
    return { id: `item-${crypto.randomUUID()}`, x: 0.1, y: 0.1, width: 0.8, height: 0.3 };
  }

  private add(item: TicketItem): void {
    const items = this.layout()[this.side];
    if (items.length >= 30) throw new Error("A ticket face can contain at most 30 items.");
    items.push(item); this.selectedId = item.id; this.hooks.changed(); this.render();
  }

  private reorder(offset: number): void {
    const items = this.layout()[this.side]; const index = items.findIndex(item => item.id === this.selectedId);
    const other = index + offset;
    if (index < 0 || other < 0 || other >= items.length) return;
    [items[index], items[other]] = [items[other]!, items[index]!];
    this.hooks.changed(); this.render();
  }

  private async importGraphic(file: File): Promise<void> {
    if (file.size === 0 || file.size > MAX_GRAPHIC_BYTES) throw new Error("Choose a nonempty graphic of at most 2 MB.");
    const buffer = await file.arrayBuffer();
    const prepared = prepareAttachment("obverse", file.name, new Uint8Array(buffer));
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Unable to read the graphic."));
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Unable to read the graphic."));
      reader.readAsDataURL(new Blob([buffer], { type: prepared.mime }));
    });
    const image = new Image(); image.src = dataUrl;
    try { await image.decode(); } catch { throw new Error("The selected graphic could not be decoded."); }
    if (image.naturalWidth * image.naturalHeight > 16000000) throw new Error("Ticket graphics must be at most 16 megapixels.");
    const layout = this.layout();
    const graphic = { id: `graphic-${crypto.randomUUID()}`, name: file.name, dataUrl };
    const candidate = { ...layout, graphics: [...layout.graphics, graphic] };
    validateTicketLayout(candidate, ticketFields(this.hooks.profile()).map(field => field.id));
    layout.graphics.push(graphic);
    this.hooks.changed(); this.render();
    select("graphic-select").value = graphic.id;
  }

  render(): void {
    const layout = this.hooks.profile().ticketLayout;
    input("layout-enable").checked = layout?.enabled ?? false;
    node<HTMLElement>("layout-controls").hidden = !layout?.enabled;
    disableControls("layout-controls", !layout?.enabled);
    if (!layout?.enabled) return;
    input("layout-width").value = String(layout.widthIn);
    input("layout-height").value = String(layout.heightIn);
    input("layout-safe").value = String(layout.safeIn);
    select("layout-paper").value = layout.paper; select("layout-mode").value = layout.mode;
    input("layout-back-enabled").checked = layout.backEnabled;
    if (!layout.backEnabled) this.side = "front";
    select("layout-side").value = this.side;
    const back = select("layout-side").querySelector<HTMLOptionElement>('option[value="back"]');
    if (back) back.disabled = !layout.backEnabled;
    const graphics = select("graphic-select"); const selectedGraphic = graphics.value;
    graphics.replaceChildren(...layout.graphics.map(graphic => {
      const option = document.createElement("option"); option.value = graphic.id; option.textContent = graphic.name; return option;
    }));
    if (layout.graphics.some(graphic => graphic.id === selectedGraphic)) graphics.value = selectedGraphic;
    const items = layout[this.side];
    if (!items.some(item => item.id === this.selectedId)) this.selectedId = items[0]?.id ?? "";
    const itemSelect = select("layout-item");
    itemSelect.replaceChildren(...items.map(item => {
      const option = document.createElement("option"); option.value = item.id; option.textContent = itemLabel(item, layout); return option;
    }));
    itemSelect.value = this.selectedId;
    const selected = this.item();
    node<HTMLElement>("layout-item-controls").hidden = !selected;
    disableControls("layout-item-controls", !selected);
    if (selected) {
      this.syncGeometry(selected);
      const text = selected.type === "text";
      node<HTMLElement>("item-text-controls").hidden = !text;
      node<HTMLElement>("item-fit-label").hidden = selected.type !== "image";
      node<HTMLElement>("item-font-label").hidden = selected.type === "image";
      disableControls("item-text-controls", !text);
      disableControls("item-fit-label", selected.type !== "image");
      disableControls("item-font-label", selected.type === "image");
      if (selected.type !== "image") input("item-font").value = String(selected.fontSize);
      if (selected.type === "text") textArea("item-text").value = selected.text;
      if (selected.type === "image") select("item-fit").value = selected.fit;
      const fields = select("item-field"); const previous = fields.value;
      fields.replaceChildren(...ticketFields(this.hooks.profile()).map(field => {
        const option = document.createElement("option"); option.value = field.id; option.textContent = field.label; return option;
      }));
      if ([...fields.options].some(option => option.value === previous)) fields.value = previous;
    }
    this.draw();
  }

  private syncGeometry(item: TicketItem): void {
    input("item-x").value = percent(item.x); input("item-y").value = percent(item.y);
    input("item-width").value = percent(item.width); input("item-height").value = percent(item.height);
  }

  draw(validate = true): void {
    const layout = this.hooks.profile().ticketLayout;
    if (!layout?.enabled) return;
    const target = node<HTMLElement>("layout-canvas");
    try {
      if (validate) validateTicketLayout(layout, ticketFields(this.hooks.profile()).map(field => field.id), this.graphicCache);
      const face = ticketFace(this.hooks.profile(), this.hooks.coin(), layout, this.side,
        { pixelsPerInch: previewScale(layout), guides: true, selectedId: this.selectedId });
      target.replaceChildren(face);
      node<HTMLElement>("layout-message").textContent = [...face.querySelectorAll<HTMLElement>(".ticket-item-text")]
        .some(item => item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1)
        ? "Some preview text does not fit its box; enlarge it or reduce its font size." : "";
    } catch (error) {
      node<HTMLElement>("layout-message").textContent = error instanceof Error ? error.message : String(error);
    }
  }

  private pointerDown(event: PointerEvent): void {
    if (!(event.target instanceof Element)) return;
    const element = event.target.closest<HTMLElement>(".ticket-item");
    if (!element?.dataset.itemId) return;
    this.selectedId = element.dataset.itemId;
    const item = this.item(); const face = element.parentElement;
    if (!item || !face) return;
    event.preventDefault();
    const canvas = node<HTMLElement>("layout-canvas");
    canvas.setPointerCapture(event.pointerId);
    this.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect: face.getBoundingClientRect(),
      item: { ...item }, resize: Boolean(event.target.closest("[data-resize]")) };
    this.render();
  }

  private pointerMove(event: PointerEvent): void {
    if (!this.drag || this.drag.pointerId !== event.pointerId) return;
    const item = this.item();
    if (!item) return;
    const dx = (event.clientX - this.drag.x) / this.drag.rect.width;
    const dy = (event.clientY - this.drag.y) / this.drag.rect.height;
    const start = this.drag.item;
    if (this.drag.resize) {
      item.width = round(Math.min(1 - start.x, Math.max(0.02, start.width + dx)));
      item.height = round(Math.min(1 - start.y, Math.max(0.02, start.height + dy)));
    } else {
      item.x = round(Math.min(1 - start.width, Math.max(0, start.x + dx)));
      item.y = round(Math.min(1 - start.height, Math.max(0, start.y + dy)));
    }
    this.syncGeometry(item); this.hooks.changed(); this.draw(false);
  }

  private pointerUp(event: PointerEvent): void {
    if (this.drag?.pointerId !== event.pointerId) return;
    this.drag = null;
    const canvas = node<HTMLElement>("layout-canvas");
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }
}
