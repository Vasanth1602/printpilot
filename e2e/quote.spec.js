import { test, expect } from "@playwright/test";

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
