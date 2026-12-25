import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Store } from "./store";
import { AttachmentKind, Result } from "../shared/types";

let store: Store;
let window: BrowserWindow;
const indexFile = path.join(__dirname, "index.html");

function handle<T>(channel: string, action: (...args: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]): Promise<Result<T>> => {
    try {
      if (event.sender !== window.webContents || event.senderFrame?.url !== pathToFileURL(indexFile).href)
        throw new Error("Unauthorized desktop request.");
      return { ok: true, value: await action(...args) };
    } catch (error) {
      const message = error instanceof Error ? error.message : "An unexpected desktop error occurred.";
      console.error(`[${channel}] ${message}`);
      return { ok: false, error: message };
    }
  });
}

function id(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new Error("Invalid stock or attachment ID.");
  return value;
}

function registerHandlers(): void {
  handle("desk:snapshot", () => store.snapshot());
  handle("desk:save-coin", (key, input) => store.saveCoin(key === null ? null : id(key), input));
  handle("desk:sell-coin", (key, input) => store.sellCoin(id(key), input));
  handle("desk:correct-sale", (key, input, reason) => store.correctSale(id(key), input, reason));
  handle("desk:return-sale", (key, input) => store.returnSale(id(key), input));
  handle("desk:settings", settings => store.saveSettings(settings));
  handle("desk:profile", profile => store.saveProfile(profile));
  handle("desk:add-attachment", async (key, kind) => {
    const coinId = id(key);
    store.coin(coinId);
    if (kind !== "obverse" && kind !== "reverse" && kind !== "invoice" && kind !== "other") throw new Error("Invalid attachment kind.");
    const picked = await dialog.showOpenDialog(window, {
      title: `Add ${kind}`, properties: ["openFile"],
      filters: [{ name: "Photos and invoices", extensions: kind === "obverse" || kind === "reverse" ? ["jpg", "jpeg", "png", "webp"] : ["jpg", "jpeg", "png", "webp", "pdf"] }]
    });
    if (picked.canceled) return false;
    const file = picked.filePaths[0];
    if (!file) throw new Error("No attachment selected.");
    store.addAttachment(coinId, kind satisfies AttachmentKind, file);
    return true;
  });
  handle("desk:open-attachment", async key => {
    const error = await shell.openPath(store.attachmentPath(id(key)));
    if (error) throw new Error(error);
  });
  handle("desk:photo", key => {
    const attachment = store.attachment(id(key));
    if (!attachment.mime.startsWith("image/")) throw new Error("This attachment is not a photo.");
    return `data:${attachment.mime};base64,${readFileSync(store.attachmentPath(attachment.id)).toString("base64")}`;
  });
  handle("desk:backup", async () => {
    const picked = await dialog.showOpenDialog(window, { title: "Choose backup destination", properties: ["openDirectory", "createDirectory"] });
    if (picked.canceled) return null;
    const folder = picked.filePaths[0];
    if (!folder) throw new Error("No backup destination selected.");
    return store.backup(folder);
  });
  handle("desk:export", async () => {
    const picked = await dialog.showSaveDialog(window, {
      title: "Export PRIVATE inventory and customer data", defaultPath: "coin-dealer-private-inventory.json",
      filters: [{ name: "JSON", extensions: ["json"] }]
    });
    if (picked.canceled) return null;
    if (!picked.filePath) throw new Error("No export destination selected.");
    const attachmentRelative = path.relative(store.attachmentsPath, picked.filePath);
    if (path.relative(store.databasePath, picked.filePath) === "" ||
        (attachmentRelative !== ".." && !attachmentRelative.startsWith(".." + path.sep) && !path.isAbsolute(attachmentRelative)))
      throw new Error("Export cannot overwrite the database or managed attachments.");
    const snapshot = store.snapshot();
    writeFileSync(picked.filePath, JSON.stringify({ schema: "coin-dealer-private/v8", exportedAt: new Date().toISOString(),
      settings: snapshot.settings, profile: snapshot.profile, coins: snapshot.coins, attachments: snapshot.attachments }, null, 2));
    return picked.filePath;
  });
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1380, height: 920, minWidth: 980, minHeight: 700, title: "Coin Dealer Desk",
    backgroundColor: "#f6f3ee",
    webPreferences: { preload: path.join(__dirname, "preload.js"), nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.on("will-prevent-unload", event => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning", buttons: ["Stay", "Discard and close"], defaultId: 0, cancelId: 0,
      message: "You have unsaved changes.", detail: "Save your changes before closing to keep them."
    });
    if (choice === 1) event.preventDefault();
  });
  window.removeMenu();
  void window.loadFile(indexFile).catch(error => { dialog.showErrorBox("Unable to open Coin Dealer Desk", String(error)); app.quit(); });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  void app.whenReady().then(() => {
    try {
      store = new Store(path.join(app.getPath("userData"), "data"));
      registerHandlers();
      createWindow();
    } catch (error) {
      dialog.showErrorBox("Coin Dealer Desk could not start", error instanceof Error ? error.message : String(error));
      app.quit();
    }
  });
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0 && store) createWindow(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("will-quit", () => { if (store) store.close(); });
}
