import { reload, startRenderer } from "../shared/ui/renderer";
import { DeskAPI, Result } from "../shared/types";
import { WebDesk } from "./browser-desk";
import { IdbStorage } from "./idb-storage";
import { DeskStorage, MemoryStorage } from "./storage";
import { SAMPLE_COINS, SAMPLE_SALES } from "./sample-data";

function toResult<T>(action: () => Promise<T>): Promise<Result<T>> {
  return action()
    .then(value => ({ ok: true, value } as const))
    .catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : "An unexpected browser error occurred." } as const));
}

function pickFile(kind: "obverse" | "reverse" | "invoice" | "other"): Promise<{ name: string; bytes: Uint8Array } | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = kind === "obverse" || kind === "reverse" ? ".jpg,.jpeg,.png,.webp" : ".jpg,.jpeg,.png,.webp,.pdf";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) { resolve(null); return; }
      void file.arrayBuffer().then(buffer => resolve({ name: file.name, bytes: new Uint8Array(buffer) }));
    }, { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

function downloadJson(filename: string, data: unknown): string {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return filename;
}

function buildApi(desk: WebDesk): DeskAPI {
  return {
    snapshot: () => toResult(async () => desk.snapshot()),
    saveCoin: (id, input) => toResult(() => desk.saveCoin(id, input)),
    sellCoin: (id, input) => toResult(() => desk.sellCoin(id, input)),
    correctSale: (id, input, reason) => toResult(() => desk.correctSale(id, input, reason)),
    returnSale: (id, input) => toResult(() => desk.returnSale(id, input)),
    saveSettings: settings => toResult(() => desk.saveSettings(settings)),
    saveProfile: profile => toResult(() => desk.saveProfile(profile)),
    addAttachment: (id, kind) => toResult(async () => {
      const file = await pickFile(kind);
      if (!file) return false;
      await desk.addAttachment(id, kind, file.name, file.bytes);
      return true;
    }),
    openAttachment: id => toResult(() => desk.openAttachment(id)),
    photo: id => toResult(() => desk.photoDataUrl(id)),
    backup: () => toResult(async () => downloadJson(`coin-dealer-data-copy-${new Date().toISOString().slice(0, 10)}.json`, desk.exportPayload())),
    exportInventory: () => toResult(async () => downloadJson("coin-dealer-private-inventory.json", desk.exportPayload()))
  };
}

function setupBanner(desk: WebDesk, storage: DeskStorage, persistent: boolean): void {
  const banner = document.querySelector<HTMLElement>("#demo-banner");
  if (!banner) return;
  banner.hidden = false;
  const text = document.querySelector<HTMLElement>("#demo-banner-text");
  if (text && !persistent)
    text.textContent = "Browser storage is unavailable, so data will not be saved after this tab closes. Demo of the desktop app, not the product.";
  const sampleButton = document.querySelector<HTMLButtonElement>("#demo-sample");
  sampleButton?.addEventListener("click", () => {
    void (async () => {
      sampleButton.disabled = true;
      let loaded = 0;
      try {
        if (desk.settings().currency !== "USD") throw new Error("Sample prices are in USD. Reset the demo or select USD before loading them.");
        for (const [index, input] of SAMPLE_COINS.entries()) {
          const coin = await desk.saveCoin(null, input);
          loaded++;
          const sale = SAMPLE_SALES.get(index);
          if (sale) await desk.sellCoin(coin.id, sale);
        }
        await reload();
      } catch (error) {
        window.alert(`${loaded} sample records were created. ${error instanceof Error ? error.message : String(error)}`);
        await reload();
      } finally {
        sampleButton.disabled = false;
      }
    })();
  });
  document.querySelector<HTMLButtonElement>("#demo-reset")?.addEventListener("click", () => {
    void (async () => {
      if (!window.confirm("Delete all demo data stored in this browser?")) return;
      await storage.clear();
      window.location.reload();
    })();
  });
}

async function boot(): Promise<void> {
  let storage: DeskStorage;
  let persistent = true;
  try {
    storage = await IdbStorage.open();
  } catch {
    storage = new MemoryStorage();
    persistent = false;
  }
  const desk = await WebDesk.open(storage);
  window.desk = buildApi(desk);
  setupBanner(desk, storage, persistent);
  startRenderer();
}

void boot();
