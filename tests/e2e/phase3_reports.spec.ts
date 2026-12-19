import { test, expect } from "@playwright/test";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("Phase 3 Reporting & Analytics E2E", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to execute live browser flow"
  );

  test("Admin opens Reports & KPIs, enables flag if needed, and runs custom report", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/work email/i).fill(ADMIN_EMAIL!);
    await page.getByLabel(/password/i).fill(ADMIN_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    await page.waitForURL(/\/admin\/dashboard/);
    await page.getByRole("link", { name: "Reports & KPIs" }).click();
    await page.waitForURL(/\/admin\/reports/);

    const enableBtn = page.getByRole("button", {
      name: /enable analytics reports/i,
    });
    if (await enableBtn.isVisible().catch(() => false)) {
      await enableBtn.click();
    }

    await expect(page.getByText("Team Velocity")).toBeVisible();
    await page.getByRole("button", { name: "Run Report" }).click();
  });
});
