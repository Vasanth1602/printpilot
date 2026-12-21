import { test, expect } from "@playwright/test";

// Mock the owner endpoints so the test cannot claim the real local shop.
// npm run test:auth exercises the actual API, MongoDB and cookie lifecycle.
test("shop setup, page reload, logout and sign in", async ({ page }) => {
  const user = {
    name: "Test owner",
    email: "owner@example.test",
    shop: "abc-xerox",
  };
  let active = false;
  await page.route("**/api/auth/*", async (route) => {
    const action = route.request().url().split("/").pop();
    if (action === "logout") {
      active = false;
      return route.fulfill({ status: 204 });
    }
    if (action === "register" || action === "login") active = true;
    if (!active)
      return route.fulfill({ status: 401, json: { error: "Sign in" } });
    return route.fulfill({
      status: action === "register" ? 201 : 200,
      json: { user },
    });
  });
  await page.route(/\/api\/shopkeeper\/orders\?/, (route) =>
    route.fulfill({
      json: {
        count: 0,
        items: [],
        summary: {
          total: 2,
          pending: 2,
          active: 2,
          collected: 0,
          collectedPaise: 0,
        },
      },
    }),
  );
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const fill = (name, value) =>
    page.getByLabel(name, { exact: true }).fill(value);
  await page.goto("/");
  await page.getByRole("link", { name: "Shopkeeper" }).click();
  await click("Set up owner account");
  await fill("Your name", user.name);
  await fill("Email", user.email);
  await fill("Password", "Synthetic passphrase");
  await fill("Confirm password", "Another passphrase");
  await fill("Shop setup code", "mock-code");
  await click("Create owner account");
  await expect(page.getByRole("alert")).toContainText("don't match");
  await fill("Confirm password", "Synthetic passphrase");
  await click("Create owner account");
  await expect(page.getByLabel("Pending orders")).toHaveText("2");
  await page.reload();
  await expect(page.getByText(user.name)).toBeVisible();
  await click("Sign out");
  await expect(page.getByText("Signed out.")).toBeVisible();
  await fill("Email", user.email);
  await fill("Password", "Synthetic passphrase");
  await click("Sign in");
  await expect(page.getByLabel("Pending orders")).toHaveText("2");
  await page.getByRole("link", { name: "Customer page" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF" })).toBeVisible();
});
