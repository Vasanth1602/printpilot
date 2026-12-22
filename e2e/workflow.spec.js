import { test, expect } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";

// Two independent browser sessions use the real API, cookies and temporary MongoDB.
test("customer and shopkeeper share a complete order lifecycle", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60000);
  const ownerContext = await browser.newContext({
    baseURL,
    viewport: { width: 1410, height: 870 },
  });
  const owner = await ownerContext.newPage();
  const click = (tab, name) =>
    tab.getByRole("button", { name, exact: true }).click();
  const screenshot = async (tab, name) => {
    if (process.env.PRINTPILOT_SCREENSHOTS === "1") {
      await tab.evaluate(() => document.fonts.ready);
      await tab.screenshot({
        path: "docs/screenshots/" + name + ".png",
        fullPage: true,
      });
    }
  };

  try {
    await owner.goto("/#shopkeeper");
    await expect(owner).toHaveTitle("PrintPilot · Shopkeeper");
    await click(owner, "Set up owner account");
    const password = randomBytes(20).toString("hex");
    for (const [field, value] of Object.entries({
      "Your name": "Demo Owner",
      Email: "owner@example.test",
      Password: password,
      "Confirm password": password,
      "Shop setup code": process.env.SHOP_SETUP_CODE,
    }))
      await owner.getByLabel(field, { exact: true }).fill(value);
    await click(owner, "Create owner account");
    await expect(owner.getByText("Live updates on")).toBeVisible();
    await expect(owner).toHaveTitle("PrintPilot · Dashboard");
    await expect(owner.getByLabel("Pending orders")).toHaveText("0");

    await page.goto("/");
    await click(page, "Try a sample PDF");
    await expect(page.locator("canvas")).toBeVisible();
    await click(page, "Double-sided");
    await click(page, "Add copy");
    await click(page, "Add copy");
    await expect(page.locator("output")).toHaveText("₹30");
    await screenshot(page, "quote");
    await click(page, "Review quote");
    // Let MongoDB commit, then lose the response before the URL changes.
    let submissions = 0;
    let savedReference;
    await page.route("**/api/orders", async (route) => {
      submissions++;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      savedReference = (await response.json()).orderNumber;
      await route.abort();
    });
    await click(page, "Place order");
    await expect(page.getByRole("alert")).toContainText("Could not confirm");
    expect(new URL(page.url()).hash).toBe("");
    await page.reload();
    const reference = page.locator(".reference");
    await expect(reference).toHaveText(/^PP-[0-9A-F]{10}$/);
    const number = await reference.innerText();
    await expect(page).toHaveTitle("PrintPilot · Order status");
    // Keep the machine's clipboard untouched and assert the private URL stays out.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText(value) {
            window.copiedText = value;
          },
        },
      });
    });
    await click(page, "Copy order number");
    await expect(page.getByText("Order number copied.")).toBeVisible();
    expect(await page.evaluate(() => window.copiedText)).toBe(number);
    expect(number).toBe(savedReference);
    expect(submissions).toBe(1);
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("printpilot:pending-order"),
      ),
    ).toBeNull();
    await page.reload();
    await expect(reference).toHaveText(number);
    await expect(page.getByText("Live updates on")).toBeVisible();

    await expect(owner.getByLabel("Pending orders")).toHaveText("1");
    await screenshot(owner, "dashboard");
    const view = "View order " + number;
    await owner.route(
      "**/api/shopkeeper/orders/" + number,
      (route) =>
        route.fulfill({ status: 503, json: { error: "Temporary read error" } }),
      { times: 1 },
    );
    await click(owner, view);
    await expect(owner.getByText(/Temporary read error/)).toBeVisible();
    await click(owner, "Retry loading order");
    await expect(owner.getByLabel("Original PDF page 1")).toBeVisible();
    await expect(owner.getByText(/Temporary read error/)).toHaveCount(0);
    await screenshot(owner, "review");

    await click(owner, "Approve order");
    await expect(page.getByText("Approved by the shop")).toBeVisible();
    await expect(owner.locator(".order-table .state-APPROVED")).toBeVisible();
    await click(owner, view);
    // A second tab sharing the owner's session reserves without invoking QZ.
    await expect(
      owner.getByRole("button", { name: "Print to PDF" }),
    ).toBeVisible();
    const peer = await ownerContext.newPage();
    await peer.goto("/#shopkeeper");
    await expect(peer.getByText("Live updates on")).toBeVisible();
    await click(peer, view);
    const attempts = "/api/shopkeeper/orders/" + number + "/print-attempts";
    const id = randomUUID();
    const grant = await peer.request.post(attempts, {
      data: { id, intent: "initial", count: 0 },
    });
    expect(grant.status()).toBe(201);
    await expect(peer.getByText(/Awaiting QZ result/)).toBeVisible();
    await expect(
      owner.getByText("Awaiting QZ result", { exact: false }),
    ).toBeVisible();
    await expect(owner.getByRole("button", { name: "Mark ready" })).toHaveCount(
      0,
    );
    const report = await peer.request.patch(attempts + "/" + id, {
      data: { state: "uncertain" },
    });
    expect(report.status()).toBe(200);
    await click(peer, "Close order");
    await click(peer, "Settings");
    await expect(peer.getByLabel("Shop name")).toBeVisible();
    await expect(
      owner.getByRole("button", { name: "Clear for retry" }),
    ).toBeVisible();
    owner.once("dialog", (dialog) => dialog.accept());
    await click(owner, "Verify sent");
    await expect(owner.getByText(/Verified sent/)).toBeVisible();
    await expect(page.getByText("Approved by the shop")).toBeVisible();
    await click(owner, "Mark ready");
    await expect(owner.locator(".order-table .state-READY")).toBeVisible();
    await expect(page.getByText("Ready for collection")).toBeVisible();
    await click(owner, view);
    await click(owner, "Mark collected");
    await expect(owner.getByLabel("Collected value")).toHaveText("₹30");
    await expect(page.getByText("Collected", { exact: true })).toBeVisible();
    await click(owner, "Settings");
    await expect(owner.getByText("Local preview only")).toBeVisible();
    await owner.getByLabel("Shop name").fill("Campus Print");
    await click(owner, "Save shop settings");
    await expect(owner.getByText(/Shop settings saved/)).toBeVisible();
    const download = owner.waitForEvent("download");
    await click(owner, "Download PNG");
    expect((await download).suggestedFilename()).toBe(
      "PrintPilot-customer.png",
    );
    await page.reload();
    await expect(page.getByText("Campus Print")).toBeVisible();
    await expect(reference).toHaveText(number);
    await click(owner, "Sign out");
    await expect(owner.getByText("Signed out.")).toBeVisible();
    await expect(peer.getByText(/Your session expired/)).toBeVisible();
  } finally {
    await ownerContext.close();
  }
});
