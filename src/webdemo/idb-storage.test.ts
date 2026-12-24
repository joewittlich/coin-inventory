import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "../shared/test-fixtures";
import { WebDesk } from "./browser-desk";
import { IdbStorage } from "./idb-storage";

test("IndexedDB adapter persists the desk document and blobs across reopens", async () => {
  const storage = await IdbStorage.open();
  await storage.clear();
  const desk = await WebDesk.open(storage);
  const coin = await desk.saveCoin(null, sample());
  assert.equal(coin.stockNumber, "CD-0001");
  await storage.putBlob("test-blob", new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }));
  const reopened = await IdbStorage.open();
  const desk2 = await WebDesk.open(reopened);
  const snapshot = await desk2.snapshot();
  assert.equal(snapshot.coins.length, 1);
  assert.equal(snapshot.coins[0]?.stockNumber, "CD-0001");
  const blob = await reopened.getBlob("test-blob");
  assert.ok(blob instanceof Blob);
  assert.deepEqual(Array.from(new Uint8Array(await blob.arrayBuffer())), [1, 2, 3]);
  assert.equal((await desk2.saveCoin(null, sample())).stockNumber, "CD-0002");
  await reopened.deleteBlob("test-blob");
  assert.equal(await reopened.getBlob("test-blob"), null);
  await reopened.clear();
  const emptyDesk = await WebDesk.open(reopened);
  assert.equal((await emptyDesk.snapshot()).coins.length, 0);
});
