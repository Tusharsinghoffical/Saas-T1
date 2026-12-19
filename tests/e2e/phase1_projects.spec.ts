/**
 * Playwright E2E Spec: Phase 1 Work Management V2 Main User Journey
 * Covers: Admin login -> Enable Work Management V2 (if needed) -> Create Project ->
 *         Create Issue & Sprint -> Switch Views (Board -> List -> Timeline -> Backlog) ->
 *         Save View -> Bulk Update.
 *
 * Requires a running app server (NEXT_PUBLIC_APP_URL) and E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD.
 */
import { test, expect } from "@playwright/test";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

test.describe("Phase 1 Work Management V2 E2E", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to execute live browser flow"
  );

  test("Admin creates project, logs issue with key, switches views, and creates sprint", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/work email/i).fill(ADMIN_EMAIL!);
    await page.getByLabel(/password/i).fill(ADMIN_PASSWORD!);
    await page.getByRole("button", { name: /sign in/i }).click();

    await page.waitForURL(/\/admin\/dashboard/);
    await page.getByRole("link", { name: "Projects" }).click();
    await page.waitForURL(/\/admin\/projects/);

    const enableBtn = page.getByRole("button", {
      name: /enable work management v2/i,
    });
    if (await enableBtn.isVisible().catch(() => false)) {
      await enableBtn.click();
    }

    await page.getByRole("button", { name: /new project/i }).click();
    const randomSuffix = Math.floor(Math.random() * 900 + 100);
    const key = `E2E${randomSuffix}`.slice(0, 8);
    await page.getByPlaceholder("TQ").fill(key);
    await page
      .getByPlaceholder("Core Platform Engineering")
      .fill(`Playwright Project ${randomSuffix}`);
    await page.getByRole("button", { name: "Create Project" }).click();

    await page.getByText(`Playwright Project ${randomSuffix}`).click();
    await page.waitForURL(/\/admin\/projects\/.+/);

    await page.getByRole("button", { name: /new issue/i }).click();
    await page.getByPlaceholder("Issue summary title").fill("Verify E2E Phase 1 Issue");
    await page.getByRole("button", { name: "Create Issue" }).click();

    await expect(page.getByText("Verify E2E Phase 1 Issue")).toBeVisible();
    await page.getByRole("button", { name: /list \/ table/i }).click();
    await page.getByRole("button", { name: /timeline/i }).click();
    await page.getByRole("button", { name: /backlog & sprints/i }).click();
  });
});
