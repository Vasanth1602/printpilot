import { test, expect } from "@playwright/test";

// Mock storage here. npm run test:orders separately exercises actual MongoDB writes.
test("retry a failed submission and reload the private receipt", async ({
  page,
}) => {
  const attempts = [];
  const receipt = {
    orderNumber: "PP-123456ABCD",
    status: "PENDING",
    document: {
      name: "PrintPilot-sample.pdf",
      expiresAt: "2030-01-01T12:00:00Z",
      expired: false,
    },
    settings: { mode: "mono", range: "", copies: 1, duplex: false },
    pricing: { sheets: 5, totalPaise: 1000 },
  };
  await page.route("**/api/orders", async (route) => {
    attempts.push(route.request().headers()["x-order-token"]);
    if (attempts.length === 1) {
      return route.fulfill({
        status: 503,
        json: { error: "Storage unavailable" },
      });
    }
    return route.fulfill({ status: 201, json: receipt });
  });
  await page.route("**/api/orders/receipt", async (route) => {
    expect(route.request().headers()["x-order-token"]).toBe(attempts[0]);
    await route.fulfill({ json: receipt });
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await click("Try a sample PDF");
  await click("Review quote");
  await click("Place order");
  await expect(page.getByRole("alert")).toContainText("Storage unavailable");
  await click("Place order");
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toMatch(/^[a-f0-9]{64}$/);
  expect(attempts[0]).toBe(attempts[1]);
  await page.reload();
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  await page.getByRole("link", { name: "Start another quote" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeVisible();
});
