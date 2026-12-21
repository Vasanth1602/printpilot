import { test, expect } from "@playwright/test";

test("removing a reviewed PDF clears its page selection and preview", async ({
  page,
}) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("Try a sample PDF").click();
  await button("Custom range").click();
  await page.getByLabel("Page range").fill("2,4");
  await button("Review quote").click();
  await expect(page.getByRole("dialog")).toContainText("₹4");
  await button("Done").click();
  await button("Remove PDF").click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(button("Review quote")).toBeDisabled();
  await button("Try a sample PDF").click();
  await expect(page.getByLabel("Original page 1")).toBeVisible();
  await expect(button("All pages")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("output")).toHaveText("₹10");
  expect(await page.pageErrors()).toEqual([]);
});

for (const width of [390, 1280]) {
  test("quote with sample PDF at width " + width, async ({ page }) => {
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await button("Try a sample PDF").click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 15000 });
    await button("Next page").click();
    await expect(page.getByText("2 / 5")).toBeVisible();
    await button("Double-sided").click();
    await button("Add copy").click();
    await button("Add copy").click();
    await expect(page.getByText("15 printed sides · 9 sheets")).toBeVisible();
    await expect(page.locator("output")).toHaveText("₹30");
    await expect
      .poll(() => page.evaluate(() => document.body.scrollWidth))
      .toBeLessThanOrEqual(width);
    await button("Review quote").click();
    await expect(page.getByRole("dialog")).toContainText("₹30");
    await button("Done").click();
    await button("Custom range").click();
    await page.getByLabel("Page range").fill("1-7");
    await expect(button("Review quote")).toBeDisabled();
    await page.getByLabel("Page range").fill("1-2, 5");
    await button("Colour · ₹5").click();
    await button("Review quote").click();
    await expect(page.getByRole("dialog")).toContainText("₹45");
  });
}
