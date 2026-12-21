import { test, expect } from "@playwright/test";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("Phase 2 Global Search & TQL E2E", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to execute live browser flow"
  );

  test("Admin opens Search & TQL, compiles filter, runs TQL search, and opens Cmd+K palette", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/work email/i).fill(ADMIN_EMAIL!);
    await page.getByLabel(/password/i).fill(ADMIN_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    await page.waitForURL(/\/admin\/dashboard/);
    await page.getByRole("link", { name: "Search & TQL" }).click();
    await page.waitForURL(/\/admin\/search/);

    const enableBtn = page.getByRole("button", { name: /enable advanced search/i });
    if (await enableBtn.isVisible().catch(() => false)) {
      await enableBtn.click();
    }

    await page.getByRole("button", { name: "Compile to TQL" }).click();
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText(/Search Results/i)).toBeVisible();

    await page.keyboard.press("Control+k");
    await expect(
      page.getByPlaceholder(/Search tasks, comments, files, projects/i)
    ).toBeVisible();
  });
});
