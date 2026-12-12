import { expect, test } from "@playwright/test";

test("sidebar collapses, expands and remembers the preference", async ({ page }) => {
  await page.goto("/");

  const shell = page.locator(".app-shell");
  const toggle = page.locator(".sidebar-toggle");

  await expect(shell).not.toHaveClass(/sidebar-collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  await toggle.click();
  await expect(shell).toHaveClass(/sidebar-collapsed/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".nav .nav-label").first()).toBeHidden();

  await page.reload();
  await expect(shell).toHaveClass(/sidebar-collapsed/);

  await toggle.click();
  await expect(shell).not.toHaveClass(/sidebar-collapsed/);
  await expect(page.locator(".nav .nav-label").first()).toBeVisible();
});
