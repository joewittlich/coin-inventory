import { profileFlip, renderTicketTemplate } from "../profile";
import { CoinInput, Profile, TicketItem, TicketLayout } from "../types";

type TicketCoin = CoinInput & { stockNumber?: string };

export function ticketFace(
  profile: Profile, coin: TicketCoin, layout: TicketLayout, side: "front" | "back",
  options: { pixelsPerInch?: number; guides?: boolean; selectedId?: string } = {}
): HTMLElement {
  const face = document.createElement("div");
  face.className = "ticket-face";
  face.dataset.side = side;
  const unit = options.pixelsPerInch;
  face.style.width = unit ? `${layout.widthIn * unit}px` : `${layout.widthIn}in`;
  face.style.height = unit ? `${layout.heightIn * unit}px` : `${layout.heightIn}in`;
  if (options.guides) {
    const guide = document.createElement("div"); guide.className = "ticket-safe-guide";
    guide.style.left = `${layout.safeIn / layout.widthIn * 100}%`;
    guide.style.right = guide.style.left;
    guide.style.top = `${layout.safeIn / layout.heightIn * 100}%`;
    guide.style.bottom = guide.style.top;
    face.append(guide);
  }
  for (const item of layout[side]) {
    const node = document.createElement("div");
    node.className = "ticket-item";
    node.dataset.itemId = item.id;
    node.style.left = `${item.x * 100}%`; node.style.top = `${item.y * 100}%`;
    node.style.width = `${item.width * 100}%`; node.style.height = `${item.height * 100}%`;
    if (item.type === "image") {
      const graphic = layout.graphics.find(entry => entry.id === item.graphicId);
      if (!graphic) throw new Error("Ticket graphic is missing.");
      const image = document.createElement("img"); image.alt = graphic.name;
      image.src = graphic.dataUrl; image.style.objectFit = item.fit;
      node.append(image);
    } else {
      const content = document.createElement("div");
      content.className = "ticket-item-text";
      content.style.fontSize = unit ? `${item.fontSize * unit / 72}px` : `${item.fontSize}pt`;
      content.textContent = item.type === "template" ? profileFlip(coin, profile) : renderTicketTemplate(item.text, coin, profile);
      node.append(content);
    }
    if (options.selectedId === item.id) {
      node.classList.add("selected");
      const handle = document.createElement("span"); handle.className = "ticket-resize-handle"; handle.dataset.resize = "true";
      node.append(handle);
    }
    face.append(node);
  }
  return face;
}

export function previewScale(layout: TicketLayout): number {
  return Math.min(300 / layout.widthIn, 300 / layout.heightIn);
}

export function itemLabel(item: TicketItem, layout: TicketLayout): string {
  if (item.type === "template") return "Current ticket text";
  if (item.type === "text") return "Text";
  return `Image: ${layout.graphics.find(graphic => graphic.id === item.graphicId)?.name ?? "Missing"}`;
}

export function createPrintPages(profile: Profile, coin: TicketCoin, layout: TicketLayout): HTMLElement {
  const root = document.createElement("div");
  root.className = `ticket-print-document ${layout.paper}`;
  const page = (): HTMLElement => {
    const element = document.createElement("section"); element.className = "ticket-print-page"; root.append(element); return element;
  };
  const first = page();
  first.append(ticketFace(profile, coin, layout, "front"));
  if (layout.mode === "foldable") {
    first.classList.add("foldable");
    first.append(ticketFace(profile, coin, layout, "back"));
  } else if (layout.mode === "duplex") page().append(ticketFace(profile, coin, layout, "back"));
  return root;
}

export async function assertPrintReady(root: HTMLElement): Promise<void> {
  await Promise.all([...root.querySelectorAll("img")].map(async image => {
    try { await image.decode(); } catch { throw new Error("A ticket graphic could not be decoded."); }
  }));
  for (const text of root.querySelectorAll<HTMLElement>(".ticket-item-text")) {
    if (text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1)
      throw new Error("Ticket text does not fit its box. Enlarge the box, reduce the font size, or shorten the text.");
  }
}
