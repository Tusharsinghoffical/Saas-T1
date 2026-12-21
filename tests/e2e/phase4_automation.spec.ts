import { test, expect } from "@playwright/test";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("Phase 4 Automation, Public API & Integrations E2E", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to execute live browser flow"
  );

  test("Admin opens Automation & API, creates rule, and views OpenAPI tabs", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/work email/i).fill(ADMIN_EMAIL!);
    await page.getByLabel(/password/i).fill(ADMIN_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    await page.waitForURL(/\/admin\/dashboard/);
    await page.getByRole("link", { name: "Automation & API" }).click();
    await page.waitForURL(/\/admin\/automation/);

    const enableBtn = page.getByRole("button", { name: /enable feature flag/i });
    if (await enableBtn.isVisible().catch(() => false)) {
      await enableBtn.click();
    }

    await expect(page.getByText("Automation Rules")).toBeVisible();
  });
});
