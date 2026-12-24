const { _electron } = require("playwright");
const assert = require("node:assert/strict");
const { mkdtempSync, mkdirSync, rmSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

(async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "coin-dealer-desktop-"));
  let desktop;
  try {
    desktop = await _electron.launch({ args: [path.join(__dirname, "smoke-entry.cjs"), folder] });
    const page = await desktop.firstWindow();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.locator("#add-btn").click();
    await page.locator('[name="name"]').fill("Crispus");
    await page.locator('[name="title"]').fill("Caesar");
    await page.locator('[name="series"]').selectOption("roman");
    await page.locator('[name="status"]').selectOption("Received");
    await page.locator('[name="receivedDate"]').fill(await page.locator('[name="acquiredDate"]').inputValue());
    await page.locator('[name="purchasePrice"]').fill("100.00");
    await page.locator('[name="desiredNet"]').fill("180.00");
    await page.locator('[name="feeBps"]').fill("12.50");
    await page.locator('[name="fixedFee"]').fill("0.30");
    await page.locator("#save-coin").click();
    assert.equal(await page.locator("#review-dialog").isVisible(), true);
    const draft = await page.evaluate(() => window.desk.snapshot());
    assert.equal(draft.value.coins.length, 0);
    await page.locator("#review-confirm").click();
    await page.locator("#stock-label").filter({ hasText: "CD-0001" }).waitFor();
    assert.ok((await page.locator("#pricing-preview").textContent()).includes("$206.06"));
    const photo = path.join(folder, "photo.png");
    const backups = path.join(folder, "backups");
    mkdirSync(backups);
    await page.screenshot({ path: photo, clip: { x: 0, y: 0, width: 40, height: 40 } });
    await desktop.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = async (_window, options) => ({
        canceled: false,
        filePaths: [options.properties.includes("openDirectory") ? picked.backups : picked.photo]
      });
    }, { photo, backups });
    await page.locator('[data-kind="obverse"]').click();
    await page.locator("#attachments img").waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector("#attachments img");
      return image && image.complete && image.naturalWidth > 0;
    });
    rmSync(photo);
    await page.locator("#backup-btn").click();
    await page.waitForFunction(() => document.querySelector("#notification").textContent.includes("Verified backup saved"));
    const backupPath = (await page.locator("#notification").textContent()).replace("Verified backup saved: ", "");
    assert.equal(existsSync(path.join(backupPath, "dealer.sqlite")), true);
    assert.equal(existsSync(path.join(backupPath, "backup.json")), true);
    await page.locator('[name="notes"]').fill("Unsaved private note");
    await page.locator("#sell-btn").click();
    assert.ok((await page.locator("#notification").textContent()).includes("Save your coin changes"));
    await page.locator("#save-coin").click();
    await page.locator("#review-confirm").click();
    await page.locator("#review-dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    await page.locator("#sell-btn").click();
    await page.locator('#sale-form [name="grossPrice"]').fill("200.00");
    await page.locator('#sale-form [name="customerName"]').fill("Test buyer");
    await page.locator('#sale-form button[type="submit"]').click();
    await page.locator("#sale-confirm-save").click();
    await page.locator("#sale-detail").waitFor({ state: "visible", timeout: 10000 }).catch(async error => {
      throw new Error(`${error.message}\nNotification: ${await page.locator("#notification").textContent()}`);
    });
    assert.ok((await page.locator("#sale-detail").textContent()).includes("Test buyer"));
    await page.locator("#inventory-nav").click();
    await page.locator("#inventory-rows .badge.sold").waitFor();
    const snapshot = await page.evaluate(() => window.desk.snapshot());
    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.value.coins[0].sale.net, 17470);
    assert.equal(snapshot.value.coins[0].stockNumber, "CD-0001");
    assert.equal(snapshot.value.attachments.length, 1);
    await desktop.close(); desktop = undefined;
    desktop = await _electron.launch({ args: [path.join(__dirname, "smoke-entry.cjs"), folder] });
    const reopened = await desktop.firstWindow();
    await reopened.locator("#inventory-rows .badge.sold").waitFor();
    assert.ok((await reopened.locator("#inventory-rows").textContent()).includes("CD-0001"));
    assert.deepEqual(errors, []);
    console.log("Desktop smoke passed: confirmed intake, fee pricing, photos, backup, unsaved-change protection, sale, inventory, restart persistence.");
  } finally {
    if (desktop) await desktop.close();
    rmSync(folder, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
