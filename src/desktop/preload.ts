import { contextBridge, ipcRenderer } from "electron";
import type { DeskAPI } from "../shared/types";

const api: DeskAPI = {
  snapshot: () => ipcRenderer.invoke("desk:snapshot"),
  saveCoin: (id, input) => ipcRenderer.invoke("desk:save-coin", id, input),
  sellCoin: (id, input) => ipcRenderer.invoke("desk:sell-coin", id, input),
  saveSettings: settings => ipcRenderer.invoke("desk:settings", settings),
  saveProfile: profile => ipcRenderer.invoke("desk:profile", profile),
  addAttachment: (id, kind) => ipcRenderer.invoke("desk:add-attachment", id, kind),
  openAttachment: id => ipcRenderer.invoke("desk:open-attachment", id),
  photo: id => ipcRenderer.invoke("desk:photo", id),
  backup: () => ipcRenderer.invoke("desk:backup"),
  exportInventory: () => ipcRenderer.invoke("desk:export")
};
contextBridge.exposeInMainWorld("desk", api);
