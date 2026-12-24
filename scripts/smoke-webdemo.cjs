const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..", "dist-webdemo");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((request, response) => {
      const requested = decodeURIComponent((request.url || "/").split("?")[0]);
      if (requested === "/favicon.ico") { response.writeHead(204); response.end(); return; }
      const file = path.join(root, requested === "/" ? "index.html" : requested);
      if (!file.startsWith(root) || !existsSync(file)) { response.writeHead(404); response.end("Not found"); return; }
      response.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      response.end(readFileSync(file));
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

(async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "coin-dealer-webdemo-"));
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/`;
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });

    await page.goto(url);
    assert.equal(await page.locator("#demo-banner").isVisible(), true);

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
    await page.locator("#review-confirm").click();
    await page.locator("#stock-label").filter({ hasText: "CD-0001" }).waitFor();
    assert.ok((await page.locator("#pricing-preview").textContent()).includes("$206.06"));

    const png = path.join(folder, "photo.png");
    writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
    const chooserPromise = page.waitForEvent("filechooser");
    await page.locator('[data-kind="obverse"]').click();
    const chooser = await chooserPromise;
    await chooser.setFiles(png);
    await page.locator("#attachments img").waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector("#attachments img");
      return image && image.complete && image.naturalWidth > 0;
    });

    await page.reload();
    await page.locator("#inventory-rows").filter({ hasText: "CD-0001" }).waitFor();
    await page.locator("#inventory-rows button.coin-link").first().click();
    await page.locator("#sell-btn").click();
    await page.locator('#sale-form [name="grossPrice"]').fill("200.00");
    await page.locator('#sale-form [name="customerName"]').fill("Test buyer");
    await page.locator('#sale-form button[type="submit"]').click();
    await page.locator("#sale-confirm-save").click();
    await page.locator("#sale-detail").waitFor({ state: "visible" });
    assert.ok((await page.locator("#sale-detail").textContent()).includes("Test buyer"));
    await page.locator("#inventory-nav").click();
    await page.locator("#inventory-rows .badge.sold").waitFor();

    const reloaded = page.waitForEvent("load");
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#demo-reset").click();
    await reloaded;
    await page.waitForFunction(() => document.querySelector("#inventory-rows")?.children.length === 0);
    await page.locator("#demo-sample").click();
    await page.waitForFunction(() => document.querySelector("#inventory-rows")?.children.length === 2);

    assert.deepEqual(errors, []);
    console.log("Webdemo smoke passed: intake, pricing, photo, reload persistence, sale, reset, sample data (no console errors).");
  } finally {
    if (browser) await browser.close();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
