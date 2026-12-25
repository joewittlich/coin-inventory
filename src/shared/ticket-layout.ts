import { assertAttachmentContents } from "./desk-core";
import { text } from "./domain";
import { TicketGraphic, TicketItem, TicketLayout } from "./types";

export const MAX_GRAPHIC_BYTES = 2 * 1024 * 1024;
const MAX_GRAPHICS_BYTES = 4 * 1024 * 1024;
const ID = /^[a-z]+-[a-f0-9-]{36}$/;

export function defaultTicketLayout(): TicketLayout {
  return {
    enabled: true, widthIn: 1.75, heightIn: 1.75, safeIn: 0.125,
    mode: "single", paper: "letter", backEnabled: false, graphics: [],
    front: [{ id: "item-00000000-0000-4000-8000-000000000001", type: "template",
      x: 0.08, y: 0.08, width: 0.84, height: 0.84, fontSize: 6 }],
    back: []
  };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid ticket layout.");
  return value as Record<string, unknown>;
}

function number(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`${label} must be between ${min} and ${max}.`);
  return value;
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Invalid ticket layout setting.");
  return value;
}

export function validateTicketTemplate(template: string, allowed: readonly string[]): void {
  const fields = new Set(allowed);
  for (const match of template.matchAll(/\{\{([^{}]+)\}\}/g)) {
    if (!fields.has(match[1] ?? "")) throw new Error(`Unknown or private ticket field: ${match[1]}.`);
  }
  const remaining = template.replace(/\{\{[^{}]+\}\}/g, "");
  if (remaining.includes("{{") || remaining.includes("}}")) throw new Error("Invalid ticket field placeholder.");
}

export function validateGraphicData(data: unknown): { dataUrl: string; size: number } {
  if (typeof data !== "string" || data.length > Math.ceil(MAX_GRAPHIC_BYTES / 3) * 4 + 30)
    throw new Error("Ticket graphics must be at most 2 MB.");
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || !match[1] || !match[2]) throw new Error("Choose a PNG, JPEG, or WebP graphic.");
  let binary: string;
  try { binary = atob(match[2]); } catch { throw new Error("Invalid ticket graphic encoding."); }
  if (!binary.length || binary.length > MAX_GRAPHIC_BYTES || btoa(binary) !== match[2])
    throw new Error("Invalid or oversized ticket graphic.");
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  assertAttachmentContents(match[1], bytes);
  return { dataUrl: data, size: bytes.length };
}

export class GraphicValidationCache {
  private readonly entries = new WeakMap<object, { dataUrl: string; size: number }>();

  validate(graphic: Record<string, unknown>): { dataUrl: string; size: number } {
    const cached = this.entries.get(graphic);
    if (cached && cached.dataUrl === graphic.dataUrl) return cached;
    const checked = validateGraphicData(graphic.dataUrl);
    this.entries.set(graphic, checked);
    return checked;
  }
}

export function validateTicketLayout(value: unknown, allowed: readonly string[], cache?: GraphicValidationCache): TicketLayout {
  const data = object(value);
  const widthIn = number(data.widthIn, "Ticket width", 0.5, 2);
  const heightIn = number(data.heightIn, "Ticket height", 0.5, 2);
  const safeIn = number(data.safeIn, "Safe inset", 0, Math.min(widthIn, heightIn) / 3);
  const mode = data.mode;
  if (mode !== "single" && mode !== "duplex" && mode !== "foldable") throw new Error("Invalid ticket print mode.");
  const paper = data.paper;
  if (paper !== "letter" && paper !== "a4") throw new Error("Invalid paper size.");
  const backEnabled = flag(data.backEnabled);
  if (!backEnabled && mode !== "single") throw new Error("Enable the back for duplex or foldable printing.");
  if (!Array.isArray(data.graphics) || data.graphics.length > 20) throw new Error("Too many ticket graphics.");
  const ids = new Set<string>();
  let total = 0;
  const graphics: TicketGraphic[] = data.graphics.map(item => {
    const graphic = object(item);
    if (typeof graphic.id !== "string" || !graphic.id.startsWith("graphic-") || !ID.test(graphic.id) || ids.has(graphic.id))
      throw new Error("Invalid or duplicate graphic ID.");
    ids.add(graphic.id);
    const checked = cache ? cache.validate(graphic) : validateGraphicData(graphic.dataUrl);
    total += checked.size;
    return { id: graphic.id, name: text(graphic.name, "Graphic name", true), dataUrl: checked.dataUrl };
  });
  if (total > MAX_GRAPHICS_BYTES) throw new Error("Ticket graphics together must be at most 4 MB.");
  function face(value: unknown): TicketItem[] {
    if (!Array.isArray(value) || value.length > 30) throw new Error("A ticket face can contain at most 30 items.");
    return value.map(value => {
      const item = object(value);
      if (typeof item.id !== "string" || !item.id.startsWith("item-") || !ID.test(item.id) || ids.has(item.id))
        throw new Error("Invalid or duplicate ticket item ID.");
      ids.add(item.id);
      const x = number(item.x, "Item position", 0, 1);
      const y = number(item.y, "Item position", 0, 1);
      const width = number(item.width, "Item width", 0.02, 1);
      const height = number(item.height, "Item height", 0.02, 1);
      if (x + width > 1.000001 || y + height > 1.000001) throw new Error("Ticket items must fit inside the cut edge.");
      const base = { id: item.id, x, y, width, height };
      if (item.type === "template") return { ...base, type: "template", fontSize: number(item.fontSize, "Font size", 4, 30) };
      if (item.type === "text") {
        if (typeof item.text !== "string" || item.text.length > 10000) throw new Error("Ticket text must be at most 10,000 characters.");
        validateTicketTemplate(item.text, allowed);
        return { ...base, type: "text", text: item.text, fontSize: number(item.fontSize, "Font size", 4, 30) };
      }
      if (item.type === "image") {
        if (typeof item.graphicId !== "string" || !graphics.some(graphic => graphic.id === item.graphicId))
          throw new Error("Ticket graphic is missing.");
        if (item.fit !== "contain" && item.fit !== "cover") throw new Error("Invalid image fit.");
        return { ...base, type: "image", graphicId: item.graphicId, fit: item.fit };
      }
      throw new Error("Invalid ticket item.");
    });
  }
  return { enabled: flag(data.enabled), widthIn, heightIn, safeIn, mode, paper, backEnabled,
    graphics, front: face(data.front), back: face(data.back) };
}
