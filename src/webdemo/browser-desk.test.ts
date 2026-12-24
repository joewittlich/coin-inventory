import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "../shared/test-fixtures";
import { ContractHarness, runDeskContract } from "../shared/desk-contract";
import { WebDesk } from "./browser-desk";
import { MemoryStorage } from "./storage";

function webdemoHarnessFactory(): () => Promise<ContractHarness> {
  const storage = new MemoryStorage();
  const build = async (): Promise<ContractHarness> => {
    const desk = await WebDesk.open(storage);
    return {
      desk,
      reopen: () => build(),
      cleanup: async () => { await storage.clear(); }
    };
  };
  return build;
}

// Same behavioural contract the desktop SQLite Store runs.
runDeskContract("webdemo WebDesk", webdemoHarnessFactory(), "webdemo", { dataPathIncludes: "IndexedDB" });

test("webdemo WebDesk: missing attachment blob fails read with a clear message", async () => {
  const storage = new MemoryStorage();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3]);
  const attachment = await desk.addAttachment(coin.id, "obverse", "photo.png", png);
  await storage.deleteBlob(attachment.storedName);
  await assert.rejects(() => desk.readAttachment(attachment.id), /missing/);
});
