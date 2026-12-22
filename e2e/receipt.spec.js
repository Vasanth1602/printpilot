import { test, expect } from "@playwright/test";

const key = "printpilot:pending-order";
test("a single failed lookup recovers automatically", async ({ page }) => {
  let connections = 0;
  page.on("websocket", (socket) => {
    if (socket.url().includes("/api/live")) connections++;
  });
  await page.route("**/api/orders/receipt", (route) =>
    route.fulfill({ json: receipt }),
  );
  await page.goto("/#order/" + "e".repeat(64));
  await expect(page.getByText("Live updates on")).toBeVisible();
  expect(connections).toBe(2);
});

test("temporary subscription outage stops after three retries and manual reconnect catches up", async ({
  page,
}) => {
  let connections = 0;
  page.on("websocket", (socket) => {
    if (socket.url().includes("/api/live")) connections++;
  });
  let status = "PENDING";
  await page.route("**/api/orders/receipt", (route) =>
    route.fulfill({ json: { ...receipt, status } }),
  );
  await page.goto("/#order/" + "f".repeat(64));
  const retry = page.getByRole("button", { name: "Reconnect live updates" });
  await expect(retry).toBeVisible({ timeout: 15000 });
  expect(connections).toBe(4);
  status = "APPROVED";
  await retry.click();
  await expect(page.getByText("Live updates on")).toBeVisible();
  await expect(page.getByText("Approved by the shop")).toBeVisible();
  expect(connections).toBe(5);
});
const saved = "a".repeat(64);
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
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
const stored = (page) => page.evaluate((k) => sessionStorage.getItem(k), key);
async function seed(page, value = saved) {
  await page.goto("/");
  // Seed the next navigation only after the current quote has read storage.
  await expect(page.getByText("Choose PDF")).toBeVisible();
  await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [key, value]);
}
async function placeSample(page) {
  for (const name of ["Try a sample PDF", "Review quote", "Place order"])
    await click(page, name);
}

test("missing receipt preserves the same token across reload and retry", async ({
  page,
}) => {
  const tokens = [];
  await page.route("**/api/orders", (route) => {
    tokens.push(route.request().headers()["x-order-token"]);
    return tokens.length === 1
      ? route.abort()
      : route.fulfill({ status: 201, json: receipt });
  });
  await page.route("**/api/orders/receipt", (route) =>
    tokens.length === 1
      ? route.fulfill({ status: 404, json: { error: "Not found" } })
      : route.fulfill({ json: receipt }),
  );
  await page.goto("/");
  await placeSample(page);
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await stored(page)).toBe(tokens[0]);
  await page.reload();
  await expect(page.getByText(/No order found yet/)).toBeVisible();
  await placeSample(page);
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(tokens).toEqual([tokens[0], tokens[0]]);
  expect(await stored(page)).toBeNull();
});

test("lookup outage blocks a new order until recovery succeeds", async ({
  page,
}) => {
  await seed(page);
  let offline = true;
  await page.route("**/api/orders/receipt", (route) =>
    offline
      ? route.fulfill({ status: 503, json: { error: "Offline" } })
      : route.fulfill({ json: receipt }),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Choose PDF")).toHaveCount(0);
  expect(await stored(page)).toBe(saved);
  offline = false;
  await click(page, "Check again");
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(await stored(page)).toBeNull();
});

test("late commit with different settings offers the original receipt", async ({
  page,
}) => {
  await seed(page);
  let found = false;
  await page.route("**/api/orders/receipt", (route) =>
    found
      ? route.fulfill({ json: receipt })
      : route.fulfill({ status: 404, json: { error: "Missing" } }),
  );
  await page.route("**/api/orders", (route) => {
    expect(route.request().headers()["x-order-token"]).toBe(saved);
    found = true;
    return route.fulfill({ status: 409, json: { error: "Different order" } });
  });
  await page.reload();
  for (const name of [
    "Try a sample PDF",
    "Add copy",
    "Review quote",
    "Place order",
    "Open earlier receipt",
  ])
    await click(page, name);
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(await stored(page)).toBeNull();
});

test("price conflict without a saved receipt keeps the price warning", async ({
  page,
}) => {
  await page.route("**/api/orders", (route) =>
    route.fulfill({ status: 409, json: { error: "Rate changed" } }),
  );
  await page.route("**/api/orders/receipt", (route) =>
    route.fulfill({ status: 404, json: { error: "Missing" } }),
  );
  await page.goto("/");
  await placeSample(page);
  await expect(page.getByRole("alert")).toHaveText("Rate changed");
});

test("malformed token is discarded and direct links take priority", async ({
  page,
}) => {
  const requested = [];
  await page.route("**/api/orders/receipt", (route) => {
    requested.push(route.request().headers()["x-order-token"]);
    return route.fulfill({ json: receipt });
  });
  await seed(page, "bad");
  await page.reload();
  await expect(page.getByText("Choose PDF")).toBeVisible();
  expect(await stored(page)).toBeNull();
  await seed(page);
  await page.goto("/#shopkeeper");
  await page.reload();
  await expect(page.getByText("Set up owner account")).toBeVisible();
  expect(requested).toEqual([]);
  const other = "b".repeat(64);
  await page.goto("/#order/" + other);
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(requested.every((t) => t === other)).toBe(true);
  expect(await stored(page)).toBe(saved);
});

test("abandoning an unresolved attempt explicitly starts a new token", async ({
  page,
}) => {
  await seed(page);
  let next;
  await page.route("**/api/orders/receipt", (route) =>
    next
      ? route.fulfill({ json: receipt })
      : route.fulfill({ status: 404, json: { error: "Missing" } }),
  );
  await page.route("**/api/orders", (route) => {
    next = route.request().headers()["x-order-token"];
    return route.fulfill({ status: 201, json: receipt });
  });
  await page.reload();
  page.once("dialog", (dialog) => dialog.accept());
  await click(page, "Start a different order");
  expect(await stored(page)).toBeNull();
  await placeSample(page);
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(next).not.toBe(saved);
});

test("blocked storage still permits an in-memory retry", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new Error("Blocked");
      },
    }),
  );
  const tokens = [];
  await page.route("**/api/orders", (route) => {
    tokens.push(route.request().headers()["x-order-token"]);
    return tokens.length === 1
      ? route.abort()
      : route.fulfill({ json: receipt });
  });
  await page.route("**/api/orders/receipt", (route) =>
    route.fulfill({ json: receipt }),
  );
  await page.goto("/");
  await placeSample(page);
  await expect(page.getByRole("alert")).toContainText("without reloading");
  await click(page, "Place order");
  await expect(page.getByText(receipt.orderNumber)).toBeVisible();
  expect(tokens).toEqual([tokens[0], tokens[0]]);
});

test("retry a failed submission and reload the private receipt", async ({
  page,
}) => {
  const attempts = [];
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
