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
    const png = path.join(folder, "photo.png");
    writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
    const designerContext = await browser.newContext();
    const designer = await designerContext.newPage();
    await designer.goto(url);
    await designer.locator("#profile-nav").click();
    await designer.locator("#layout-enable").check();
    await designer.locator("#layout-width").fill("3");
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), false);
    await designer.locator("#layout-enable").uncheck();
    assert.equal(await designer.locator("#layout-width").isDisabled(), true);
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), true);
    await designer.locator("#layout-enable").check();
    assert.equal(await designer.locator("#layout-width").isDisabled(), false);
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), false);
    designer.once("dialog", dialog => dialog.accept());
    await designer.locator("#inventory-nav").click();
    await designer.locator("#profile-nav").click();
    assert.equal(await designer.locator("#layout-width").isDisabled(), true);
    await designer.locator('#profile-form button[type="submit"]').click();
    await designer.getByText("Profile and ticket saved.").waitFor();

    await designer.locator("#layout-enable").check();
    await designer.locator("#item-x").fill("101");
    await designer.locator("#item-remove").click();
    assert.equal(await designer.locator("#item-x").isDisabled(), true);
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), true);
    await designer.evaluate(() => { document.querySelector("#notification").textContent = ""; });
    await designer.locator('#profile-form button[type="submit"]').click();
    await designer.getByText("Profile and ticket saved.").waitFor();
    await designer.locator("#graphic-upload").setInputFiles(png);
    await designer.locator("#graphic-select option").waitFor({ state: "attached" });
    await designer.locator("#layout-add-text").click();
    await designer.evaluate(() => {
      const original = window.atob;
      window.graphicDecodes = 0;
      window.atob = value => { window.graphicDecodes++; return original(value); };
    });
    await designer.locator("#item-text").fill("{{notes}}");
    assert.match(await designer.locator("#layout-message").textContent(), /private/);
    await designer.locator("#item-text").fill("{{name}}");
    await designer.locator("#item-x").fill("15");
    await designer.locator('#profile-builtins .profile-row[data-id="name"] [data-field="label"]').fill("Issuer");
    assert.equal(await designer.evaluate(() => window.graphicDecodes), 0);
    assert.equal(await designer.locator("#item-x").isDisabled(), false);
    await designer.locator("#item-font").fill("2");
    const textId = await designer.locator("#layout-item").inputValue();
    await designer.locator("#graphic-add").click();
    assert.equal(await designer.locator("#item-font").isDisabled(), true);
    await designer.locator("#layout-item").selectOption(textId);
    assert.equal(await designer.locator("#item-font").isDisabled(), false);
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), false);
    await designer.locator("#item-remove").click();
    assert.equal(await designer.locator("#item-font").isDisabled(), true);
    assert.equal(await designer.locator("#profile-form").evaluate(form => form.checkValidity()), true);
    await designer.evaluate(() => { document.querySelector("#notification").textContent = ""; });
    await designer.locator('#profile-form button[type="submit"]').click();
    await designer.getByText("Profile and ticket saved.").waitFor();
    assert.ok(await designer.evaluate(() => window.graphicDecodes) > 0);
    await designerContext.close();

    const unavailableContext = await browser.newContext();
    const unavailable = await unavailableContext.newPage();
    const unavailableErrors = [];
    unavailable.on("pageerror", error => unavailableErrors.push(error.message));
    await unavailable.addInitScript(() => {
      Storage.prototype.getItem = () => { throw new Error("storage unavailable"); };
      Storage.prototype.setItem = () => { throw new Error("storage unavailable"); };
    });
    await unavailable.goto(url);
    await unavailable.getByText("Unable to load the appearance preference", { exact: false }).waitFor().catch(async error => {
      throw new Error(`${error.message}\nNotification: ${await unavailable.locator("#notification").textContent()}\nErrors: ${unavailableErrors.join("; ")}`);
    });
    await unavailable.locator("#theme-toggle").click();
    assert.equal(await unavailable.locator("#theme-toggle").getAttribute("aria-pressed"), "true");
    await unavailable.getByText("Unable to save the appearance preference", { exact: false }).waitFor();
    await unavailableContext.close();

    const currencyContext = await browser.newContext();
    const currencyPage = await currencyContext.newPage();
    await currencyPage.goto(url);
    await currencyPage.locator("#settings-nav").click();
    await currencyPage.locator('#settings-form [name="currency"]').fill("GBP");
    await currencyPage.locator("#settings-platform-preset").selectOption("whatnot");
    await currencyPage.getByText("The Whatnot preset applies to U.S. dollar sales only.").waitFor();
    await currencyPage.locator('#settings-form button[type="submit"]').click();
    await currencyPage.getByText("Default platform settings saved.", { exact: false }).waitFor();
    const currencyAlert = currencyPage.waitForEvent("dialog").then(async warning => {
      assert.match(warning.message(), /Sample prices are in USD/);
      await warning.accept();
    });
    await currencyPage.locator("#demo-sample").click();
    await currencyAlert;
    assert.equal((await currencyPage.evaluate(() => window.desk.snapshot())).value.coins.length, 0);
    await currencyContext.close();

    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });

    await page.goto(url);
    await page.locator("#demo-banner").waitFor({ state: "visible" });

    const theme = page.locator("#theme-toggle");
    assert.equal(await theme.getAttribute("aria-pressed"), "false");
    await theme.focus();
    await page.keyboard.press("Space");
    assert.equal(await theme.getAttribute("aria-pressed"), "true");
    const contrast = await page.evaluate(() => {
      const ratio = (foreground, background) => {
        const luminance = value => {
          const channels = value.match(/\d+/g).slice(0, 3).map(Number).map(channel => {
            const s = channel / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        };
        const a = luminance(foreground), b = luminance(background);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      return [[".stat", ".stat"], [".stat span", ".stat"], ["#search", "#search"],
        ["#add-btn", "#add-btn"], ["th", "th"], [".demo-banner", ".demo-banner"],
        ["#theme-toggle", "aside"], ["#sell-btn", "#sell-btn"],
        ["#profile-view .muted", "#profile-view"], ["#review-dialog", "#review-dialog"]].map(([text, background]) => ({
          text, value: ratio(getComputedStyle(document.querySelector(text)).color,
            getComputedStyle(document.querySelector(background)).backgroundColor)
        }));
    });
    for (const result of contrast) assert.ok(result.value >= 4.5, `${result.text} contrast: ${result.value}`);
    await page.reload();
    await page.locator("#demo-banner").waitFor({ state: "visible" });
    assert.equal(await theme.getAttribute("aria-pressed"), "true");
    await theme.click();
    assert.equal(await theme.getAttribute("aria-pressed"), "false");
    await page.reload();
    await page.locator("#demo-banner").waitFor({ state: "visible" });
    assert.equal(await theme.getAttribute("aria-pressed"), "false");
    await theme.click();
    assert.equal(await theme.getAttribute("aria-pressed"), "true");

    await page.locator("#profile-nav").click();
    const nameRow = page.locator('#profile-builtins .profile-row[data-id="name"]');
    await nameRow.locator('[data-field="label"]').fill("Issuer");
    await page.locator('#profile-builtins .profile-row[data-id="mintmark"] [data-field="visible"]').uncheck();
    await page.locator('#profile-builtins .profile-row[data-id="sale.grossPrice"] [data-field="label"]').fill("Price realized");
    await page.locator('#profile-builtins .profile-row[data-id="sale.notes"] [data-field="visible"]').uncheck();
    const refundField = page.locator('#profile-builtins .profile-row[data-id="return.refund"]');
    await refundField.locator('[data-field="label"]').fill("Amount refunded");
    await refundField.getByRole("button", { name: "Move Refund paid by seller up" }).click();
    const ids = {};
    for (const [type, name] of [["text", "Collection"], ["date", "Inspected"], ["number", "Reference number"], ["dropdown", "Grade"]]) {
      await page.locator("#profile-add-type").selectOption(type);
      await page.locator("#profile-add").click();
      const row = page.locator("#profile-custom .profile-row").last();
      ids[type] = await row.getAttribute("data-id");
      await row.locator('[data-field="label"]').fill(name);
      if (type === "text") await row.locator('[data-field="public"]').check();
      if (type === "dropdown") await row.locator('[data-field="options"]').fill("Fine\nGood");
    }
    await page.locator("#ticket-default").uncheck();
    await page.locator("#ticket-template").fill("Issuer: {{name}}\nCollection: ");
    await page.locator("#ticket-field").selectOption(ids.text);
    await page.locator("#ticket-insert").click();
    assert.ok((await page.locator("#ticket-template").inputValue()).includes(`{{${ids.text}}}`));
    await page.locator('#profile-form button[type="submit"]').click();
    await page.getByText("Profile and ticket saved.").waitFor();

    await page.locator("#inventory-nav").click();
    await page.locator("#add-btn").click();
    await page.locator('[name="name"]').fill("Crispus");
    await theme.click();
    await theme.click();
    assert.equal(await page.locator('[name="name"]').inputValue(), "Crispus");
    await page.locator('[name="title"]').fill("Caesar");
    await page.locator('[name="series"]').selectOption("roman");
    await page.locator('[name="status"]').selectOption("Received");
    await page.locator('[name="receivedDate"]').fill(await page.locator('[name="acquiredDate"]').inputValue());
    await page.locator('[name="purchasePrice"]').fill("100.00");
    for (const name of ["buyerPremium", "shipping", "tax"]) await page.locator(`[name="${name}"]`).fill("0");
    await page.locator('[name="grade"]').fill("Fine");
    await page.locator('[name="provenance"]').fill("Old cabinet");
    await page.locator('[name="location"]').fill("Tray B");
    await page.locator('[name="desiredProfitBps"]').fill("80.00");
    await page.locator("#coin-platform-preset").selectOption("whatnot");
    assert.equal(await page.locator('#coin-form [name="feeBps"]').inputValue(), "4.00");
    assert.equal(await page.locator('#coin-form [name="processingBps"]').inputValue(), "2.90");
    await page.locator('[name="feeBps"]').fill("12.50");
    await page.locator('#coin-form [name="processingBps"]').fill("0.00");
    await page.locator('[name="fixedFee"]').fill("0.30");
    assert.equal(await page.locator('[name="mintmark"]').count(), 0);
    assert.equal(await page.getByLabel("Issuer", { exact: true }).count(), 1);
    await page.locator(`[name="${ids.text}"]`).fill("Cabinet A");
    await page.locator(`[name="${ids.date}"]`).fill("2025-02-28");
    await page.locator(`[name="${ids.number}"]`).fill("-1.25");
    await page.locator(`[name="${ids.dropdown}"]`).selectOption("Fine");
    assert.equal(await page.locator("#flip-preview").textContent(), "Issuer: Crispus\nCollection: Cabinet A");
    assert.equal(await page.locator("#flip-preview").evaluate(element => getComputedStyle(element).backgroundColor), "rgb(255, 255, 255)");
    assert.equal(await page.locator("#flip-preview").evaluate(element => getComputedStyle(element).color), "rgb(17, 17, 17)");
    await page.locator("#save-coin").click();
    assert.equal(await page.locator("#review-dialog").isVisible(), true);
    await page.locator("#review-confirm").click();
    await page.locator("#stock-label").filter({ hasText: "CD-0001" }).waitFor();
    assert.ok((await page.locator("#pricing-preview").textContent()).includes("$206.06"));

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
    assert.equal(await page.locator('#sale-form [name="grossPrice"]').locator("..").textContent(), "Price realized");
    assert.equal(await page.locator('#sale-form [name="notes"]').count(), 0);
    await page.locator('#sale-form [name="grossPrice"]').fill("200.00");
    await page.locator('#sale-form [name="shippingIncome"]').fill("0.00");
    await page.locator('#sale-form [name="otherCosts"]').fill("0.00");
    await page.locator("#sale-platform-preset").selectOption("whatnot");
    await page.locator('#sale-form [name="buyerShipping"]').fill("4.99");
    await page.locator('#sale-form [name="buyerTax"]').fill("0.85");
    assert.match(await page.locator("#sale-preview").textContent(), /\$14\.27/);
    await page.locator('#sale-form [name="customerName"]').fill("Test buyer");
    await page.locator('#sale-form button[type="submit"]').click();
    await page.locator("#sale-confirm-save").click();
    await page.locator("#sale-detail").waitFor({ state: "visible" });
    assert.ok((await page.locator("#sale-detail").textContent()).includes("Test buyer"));
    assert.equal(await page.locator("#coin-platform-preset").isDisabled(), true);
    const soldBefore = (await page.evaluate(() => window.desk.snapshot())).value.coins[0];
    await page.locator("#inventory-nav").click();
    await page.locator("#search").fill("Cabinet A");
    assert.equal(await page.locator("#inventory-rows tr").count(), 1);
    await page.locator("#search").fill("Test buyer");
    assert.equal(await page.locator("#inventory-rows tr").count(), 1);
    await page.locator("#search").fill("Tray B");
    assert.equal(await page.locator("#inventory-rows tr").count(), 1);
    await page.locator("#search").fill("not a customer");
    assert.equal(await page.locator("#inventory-rows tr").count(), 0);
    await page.locator("#search").fill("");
    await page.locator("#settings-nav").click();
    await page.locator('#settings-form [name="platform"]').fill("Unsaved settings");
    page.once("dialog", dialog => dialog.dismiss());
    await page.locator("#inventory-nav").click();
    assert.equal(await page.locator("#settings-view").isVisible(), true);
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#inventory-nav").click();
    await page.locator("#settings-nav").click();
    assert.notEqual(await page.locator('#settings-form [name="platform"]').inputValue(), "Unsaved settings");
    await page.locator("#profile-nav").click();
    await page.locator("#ticket-template").fill(`Sold: {{name}} / {{${ids.text}}}`);
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    await page.locator("#inventory-nav").click();
    await page.locator("#inventory-rows .badge.sold").waitFor();
    await page.locator("#inventory-rows button.coin-link").first().click();
    assert.equal(await page.locator("#flip-preview").textContent(), "Sold: Crispus / Cabinet A");
    assert.deepEqual((await page.evaluate(() => window.desk.snapshot())).value.coins[0], soldBefore);
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.locator("#flip-preview").isVisible(), true);
    assert.equal(await page.locator("#flip-preview").evaluate(element => getComputedStyle(element).color), "rgb(37, 45, 43)");
    assert.equal(await page.locator("#demo-banner").isVisible(), false);
    await page.emulateMedia({ media: "screen" });

    await page.locator("#profile-nav").click();
    await page.locator("#layout-enable").check();
    await page.locator("#layout-add-text").click();
    await page.locator(`#profile-custom .profile-row[data-id="${ids.number}"] [data-field="public"]`).check();
    assert.equal(await page.locator(`#item-field option[value="${ids.number}"]`).count(), 1);
    await page.locator(`#profile-custom .profile-row[data-id="${ids.number}"] [data-field="public"]`).uncheck();
    await page.locator("#item-remove").click();
    const item = page.locator("#layout-canvas .ticket-item.selected");
    await item.scrollIntoViewIfNeeded();
    const before = Number(await page.locator("#item-x").inputValue());
    const box = await item.boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 45, box.y + 40, { steps: 4 });
    await page.mouse.up();
    assert.ok(Number(await page.locator("#item-x").inputValue()) > before);
    const oldWidth = Number(await page.locator("#item-width").inputValue());
    const handle = await page.locator("#layout-canvas .ticket-resize-handle").boundingBox();
    await page.mouse.move(handle.x + 6, handle.y + 6);
    await page.mouse.down();
    await page.mouse.move(handle.x - 10, handle.y - 10, { steps: 4 });
    await page.mouse.up();
    assert.ok(Number(await page.locator("#item-width").inputValue()) < oldWidth);
    await page.locator("#graphic-upload").setInputFiles(png);
    await page.locator("#graphic-select option").waitFor({ state: "attached" });
    await page.locator("#layout-mode").selectOption("duplex");
    await page.locator("#layout-side").selectOption("back");
    await page.locator("#graphic-add").click();
    await page.evaluate(() => { document.querySelector("#notification").textContent = ""; });
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector("#notification").textContent === "Profile and ticket saved.");
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    assert.equal((await page.evaluate(() => window.desk.snapshot())).value.profile.ticketLayout.mode, "duplex");
    await page.reload();
    await page.locator("#inventory-rows button.coin-link").first().click();
    await page.locator("#flip-visual-preview .ticket-face").first().waitFor();
    assert.equal(await page.locator("#flip-visual-preview .ticket-face").count(), 2);
    assert.equal(await page.locator("#flip-visual-preview .ticket-face").first().evaluate(element => getComputedStyle(element).backgroundColor), "rgb(255, 255, 255)");
    assert.match(await page.locator('#flip-visual-preview [data-side="front"]').textContent(), /Sold: Crispus \/ Cabinet A/);
    assert.equal(await page.locator('#flip-visual-preview [data-side="back"] img').count(), 1);
    assert.deepEqual((await page.evaluate(() => window.desk.snapshot())).value.coins[0], soldBefore);

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator("#print-flip").click();
    await page.waitForFunction(() => document.body.classList.contains("printing-visual"));
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.locator("#ticket-print-root .ticket-face").first().evaluate(element => getComputedStyle(element).backgroundColor), "rgb(255, 255, 255)");
    const dimensions = await page.locator("#ticket-print-root .ticket-face").first().evaluate(element => {
      const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height };
    });
    assert.ok(Math.abs(dimensions.width - 168) < 0.1 && Math.abs(dimensions.height - 168) < 0.1);
    const positions = await page.locator("#ticket-print-root .ticket-face").evaluateAll(elements => elements.map(element => {
      const face = element.getBoundingClientRect(), parent = element.parentElement.getBoundingClientRect();
      return { x: face.left - parent.left, y: face.top - parent.top };
    }));
    assert.deepEqual(positions[0], positions[1]);
    assert.equal((await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, 2);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.emulateMedia({ media: "screen" });
    await page.locator("#profile-nav").click();
    await page.locator("#layout-mode").selectOption("foldable");
    await page.locator("#layout-paper").selectOption("a4");
    await page.evaluate(() => { document.querySelector("#notification").textContent = ""; });
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector("#notification").textContent === "Profile and ticket saved.");
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    assert.equal((await page.evaluate(() => window.desk.snapshot())).value.profile.ticketLayout.mode, "foldable");
    await page.locator("#inventory-nav").click();
    await page.locator("#inventory-rows button.coin-link").first().click();
    await page.locator("#print-flip").click();
    await page.waitForFunction(() => document.body.classList.contains("printing-visual"));
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.locator("#ticket-print-root .foldable .ticket-face").count(), 2);
    const paper = await page.locator("#ticket-print-root .ticket-print-page").evaluate(element => {
      const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height };
    });
    assert.ok(Math.abs(paper.width - 210 / 25.4 * 96) < 0.1 && Math.abs(paper.height - 297 / 25.4 * 96) < 0.1);
    assert.equal((await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, 1);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.emulateMedia({ media: "screen" });

    await page.locator("#profile-nav").click();
    await page.locator("#layout-side").selectOption("front");
    await page.locator("#layout-add-text").click();
    await page.locator("#item-text").fill("A".repeat(1000));
    await page.evaluate(() => { document.querySelector("#notification").textContent = ""; });
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector("#notification").textContent === "Profile and ticket saved.");
    await page.locator("#inventory-nav").click();
    await page.locator("#inventory-rows button.coin-link").first().click();
    await page.locator("#print-flip").click();
    await page.getByText("Ticket text does not fit its box.", { exact: false }).waitFor();
    assert.equal(await page.locator("#ticket-print-root .ticket-face").count(), 0);

    await page.locator("#correct-sale").click();
    await page.locator('#sale-form [name="actualFee"]').fill("10.00");
    await page.locator('#sale-form [name="correctionReason"]').fill("Settlement adjustment");
    await page.locator('#sale-form button[type="submit"]').click();
    await page.locator("#sale-confirm-save").click();
    await page.getByText("Settlement adjustment", { exact: false }).waitFor();
    await page.locator("#return-sale").click();
    assert.equal(await page.locator("#return-fields label").first().textContent(), "Amount refunded");
    assert.equal(await page.locator('#return-form [name="refund"]').inputValue(), "");
    await page.locator('#return-form [name="refund"]').fill("200.00");
    await page.locator('#return-form [name="feesRecovered"]').fill("5.00");
    await page.locator('#return-form [name="returnCosts"]').fill("3.00");
    await page.locator('#return-form [name="reason"]').fill("Customer return");
    page.once("dialog", dialog => dialog.accept());
    await page.locator('#return-form button[type="submit"]').click();
    await page.locator("#sale-detail").filter({ hasText: "Reason: Customer return" }).waitFor();
    const returned = (await page.evaluate(() => window.desk.snapshot())).value.coins[0];
    assert.equal(returned.status, "Received");
    assert.equal(returned.sale, null);
    assert.equal(returned.saleHistory.length, 2);
    await page.locator("#inventory-nav").click();
    await page.locator("#search").fill("Test buyer");
    assert.equal(await page.locator("#inventory-rows tr").count(), 1);
    await page.reload();
    assert.equal((await page.evaluate(() => window.desk.snapshot())).value.coins[0].saleHistory.length, 2);

    await page.locator("#add-btn").click();
    await page.locator('[name="name"]').fill("In transit");
    await page.locator('[name="title"]').fill("Type");
    assert.equal(await page.locator('[name="purchasePrice"]').inputValue(), "");
    assert.match(await page.locator("#pricing-preview").textContent(), /unavailable until all purchase costs/i);
    await page.locator("#save-coin").click();
    await page.locator("#review-confirm").click();
    await page.locator("#stock-label").filter({ hasText: "CD-0002" }).waitFor();
    await page.locator("#ship-btn").click();
    await page.locator('[name="carrier"]').fill("Post");
    await page.locator('[name="trackingNumber"]').fill("TRACK123");
    await page.locator("#save-coin").click();
    await page.locator("#review-confirm").click();
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    let transit = (await page.evaluate(() => window.desk.snapshot())).value.coins.find(coin => coin.stockNumber === "CD-0002");
    assert.equal(transit.status, "Shipped");
    assert.equal(transit.trackingNumber, "TRACK123");
    await page.locator("#receive-btn").click();
    await page.locator("#save-coin").click();
    await page.locator("#review-confirm").click();
    await page.waitForFunction(() => document.body.getAttribute("aria-busy") === null);
    transit = (await page.evaluate(() => window.desk.snapshot())).value.coins.find(coin => coin.stockNumber === "CD-0002");
    assert.equal(transit.status, "Received");
    assert.ok(transit.receivedDate);

    const reloaded = page.waitForEvent("load");
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#demo-reset").click();
    await reloaded;
    await page.waitForFunction(() => document.querySelector("#inventory-rows")?.children.length === 0);
    await page.locator("#settings-nav").click();
    await page.locator("#settings-platform-preset").selectOption("whatnot");
    assert.equal(await page.locator('#settings-form [name="feeBps"]').inputValue(), "4.00");
    assert.equal(await page.locator('#settings-form [name="processingBps"]').inputValue(), "2.90");
    await page.locator('#settings-form [name="platform"]').fill("My platform");
    await page.locator('#settings-form button[type="submit"]').click();
    await page.getByText("Default platform settings saved.", { exact: false }).waitFor();
    const settingsBefore = (await page.evaluate(() => window.desk.snapshot())).value.settings;
    await page.locator("#inventory-nav").click();
    await page.locator("#demo-sample").click();
    await page.waitForFunction(() => document.querySelector("#inventory-rows")?.children.length === 32);
    let sample = (await page.evaluate(() => window.desk.snapshot())).value;
    assert.deepEqual(sample.settings, settingsBefore);
    assert.deepEqual(new Set(sample.coins.map(coin => coin.status)), new Set(["Purchased", "Received", "Listed", "Sold"]));
    assert.equal(sample.coins.filter(coin => coin.sale).length, 7);
    assert.equal(sample.coins.filter(coin => coin.notes.includes("Heritage Showcase 61667")).length, 30);
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#inventory-rows")?.children.length === 32);
    sample = (await page.evaluate(() => window.desk.snapshot())).value;
    assert.deepEqual(sample.settings, settingsBefore);
    assert.equal(sample.coins.filter(coin => coin.sale).length, 7);

    assert.deepEqual(errors, []);
    console.log("Webdemo smoke passed: inventory, configurable sale and return fields, printing, and reset (no console errors).");
  } finally {
    if (browser) await browser.close();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
