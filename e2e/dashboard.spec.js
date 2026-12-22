import { test, expect } from "@playwright/test";
import { PDFDocument, PDFName } from "pdf-lib";

// Exercise the real React UI and sample PDF without changing any shop orders.
// Database writes and session checks are covered in dashboard.test.js.
async function openDashboard(page) {
  const order = {
    orderNumber: "PP-123456789A",
    status: "PENDING",
    createdAt: "2026-12-21T12:00:00Z",
    document: { name: "Class notes.pdf", expired: false },
    settings: {
      mode: "mono",
      duplex: true,
      copies: 2,
      range: "2,4",
      paperSize: "A4",
    },
    pricing: {
      totalPages: 5,
      pages: [2, 4],
      sheets: 2,
      sides: 4,
      unitPaise: 200,
      totalPaise: 800,
    },
    history: [],
    printAttempts: [],
  };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          name: "Demo owner",
          email: "owner@example.test",
          shop: "abc-xerox",
        },
      },
    }),
  );
  // Keep the bytes available even when a quick status change closes the viewer.
  const sample = await page.request.get("/api/sample.pdf");
  expect(sample.ok()).toBe(true);
  const pdf = await sample.body();
  await page.route(/\/api\/shopkeeper\/orders/, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/print-attempts")) {
      const { id, intent, count, confirmed } = route.request().postDataJSON();
      expect(count).toBe(order.printAttempts.length);
      expect(intent).toBe(count ? "reprint" : "initial");
      if (count) expect(confirmed).toBe(true);
      const dispatchBy = new Date(Date.now() + 30000).toISOString();
      order.printAttempts.push({
        id,
        intent,
        state: "reserved",
        dispatchBy,
        updatedAt: new Date().toISOString(),
      });
      return route.fulfill({
        status: 201,
        json: { id, granted: true, dispatchBy },
      });
    }
    if (url.pathname.includes("/print-attempts/")) {
      const last = order.printAttempts.at(-1);
      expect(url.pathname.endsWith(last.id)).toBe(true);
      last.state = route.request().postDataJSON().state;
      return route.fulfill({ json: last });
    }
    if (url.pathname.endsWith("/document")) {
      return route.fulfill({ contentType: "application/pdf", body: pdf });
    }
    if (url.pathname.endsWith("/status")) {
      const update = route.request().postDataJSON();
      expect(update.from).toBe(order.status);
      order.status = update.status;
      order.rejectionReason = update.reason;
      order.history.push({
        from: update.from,
        to: update.status,
        at: new Date().toISOString(),
      });
      return route.fulfill({ json: order });
    }
    if (url.pathname.endsWith(order.orderNumber))
      return route.fulfill({ json: order });
    const params = url.searchParams;
    const active = !["REJECTED", "COLLECTED"].includes(order.status);
    const collected = order.status === "COLLECTED";
    const match =
      (params.get("scope") === "all" ||
        (params.get("scope") === "active") === active) &&
      (!params.get("status") || order.status === params.get("status")) &&
      order.document.name.includes(params.get("q") || "");
    return route.fulfill({
      json: {
        items: match ? [order] : [],
        count: match ? 1 : 0,
        summary: {
          total: 1,
          active: Number(active),
          pending: Number(order.status === "PENDING"),
          collected: Number(collected),
          collectedPaise: collected ? 800 : 0,
        },
      },
    });
  });
  await page.goto("/#shopkeeper");
  await expect(page.getByLabel("Pending orders")).toHaveText("1");
  return order;
}

test("owner previews selected pages, approves, marks ready and records collection", async ({
  page,
}) => {
  const order = await openDashboard(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const view = button("View order " + order.orderNumber);
  await page.getByLabel("Search orders").fill("Unknown");
  await expect(page.getByText("No matching orders")).toBeVisible();
  await button("Clear filters").click();
  await view.click();
  await expect(page.getByLabel("Original PDF page 2")).toBeVisible({
    timeout: 15000,
  });
  await button("Next selected page").click();
  await expect(page.getByLabel("Original PDF page 4")).toBeVisible();
  await button("Approve order").click();
  await expect(page.getByLabel("Pending orders")).toHaveText("0");
  await view.click();
  await button("Mark ready").click();
  await expect(page.locator(".order-table .state-READY")).toBeVisible();
  await view.click();
  await button("Mark collected").click();
  await expect(page.getByLabel("Collected value")).toHaveText("₹8");
  await button("History").click();
  await expect(view).toBeVisible();
  await view.click();
  await expect(page.locator(".order-events li")).toHaveCount(4);
  await expect(button("Approve order")).toHaveCount(0);
});

test("B&W handoff contains only the selected grayscale pages", async ({
  page,
}) => {
  // Replace only the external printer bridge. No CI job may access a local printer.
  await page.route("**/assets/qz-tray-*.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export default {
      websocket: {isActive: () => true},
      printers: {find: async () => "Microsoft Print to PDF"},
      configs: {create: (printer, options) => ({printer, options})},
      print: async (config, [job]) => {window.testPrint = {config, job}}
    }`,
    }),
  );
  const order = await openDashboard(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const view = button("View order " + order.orderNumber);
  await view.click();
  await button("Approve order").click();
  await expect(page.getByLabel("Pending orders")).toHaveText("0");
  await view.click();
  await button("Print to PDF").click();
  await expect(page.getByText(/Sent to QZ Tray/)).toBeVisible({
    timeout: 15000,
  });
  await expect(button("Print to PDF")).toHaveCount(0);
  expect(order.status).toBe("APPROVED");
  const { config, job } = await page.evaluate(() => window.testPrint);
  expect(config.options).toMatchObject({
    copies: 2,
    duplex: true,
    colorType: "grayscale",
  });
  expect(job.options.pageRanges).toBeUndefined();
  const pdf = await PDFDocument.load(Buffer.from(job.data, "base64"));
  expect(pdf.getPageCount()).toBe(2);
  for (const sheet of pdf.getPages()) {
    const images = sheet.node.Resources().lookup(PDFName.of("XObject"));
    expect(images.keys()).toHaveLength(1);
    expect(
      images
        .lookup(images.keys()[0])
        .dict.get(PDFName.of("ColorSpace"))
        .toString(),
    ).toBe("/DeviceGray");
  }
  await page.reload();
  await view.click();
  await expect(page.getByText("Print attempts (1)")).toBeVisible();
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Reprint").click();
  expect(order.printAttempts).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await button("Reprint").click();
  await expect(page.getByText(/Sent to QZ Tray/)).toHaveCount(2);
  expect(order.printAttempts).toHaveLength(2);
});

test("mobile rejection requires a reason and moves the order to history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const order = await openDashboard(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await button("Orders").click();
  await button("View order " + order.orderNumber).click();
  await button("Reject").click();
  await expect(button("Confirm rejection")).toBeDisabled();
  await page
    .getByLabel("Reason shown to customer")
    .fill("The shop is closing.");
  await button("Confirm rejection").click();
  await expect(page.getByText("No orders here yet")).toBeVisible();
  await button("History").click();
  await button("View order " + order.orderNumber).click();
  await expect(page.getByText("Reason: The shop is closing.")).toBeVisible();
});
