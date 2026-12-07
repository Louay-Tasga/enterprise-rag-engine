import { test, expect } from "@playwright/test";
test("public demo navigates actual documents and preserves read-only permissions", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(
    page.getByRole("heading", { name: "Your team's knowledge, within reach." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Documents", exact: false })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Documents", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Upload documents" }),
  ).toHaveCount(0);
  await page.getByRole("textbox", { name: "Search documents" }).fill("HX-400");
  await expect(
    page.getByRole("button", { name: /HX-400 hydraulic pump specifications/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /HX-400 hydraulic pump specifications/ })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page
      .getByText("SYNTHETIC DEMONSTRATION MATERIAL.", { exact: false })
      .last(),
  ).toBeVisible();
});
test("private workspace requires authentication", async ({ page }) => {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: "Your private workspace." }),
  ).toBeVisible();
});
test("mobile layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await expect(
    page.getByRole("textbox", { name: "Ask a question" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('real local generation opens its validated citation', async ({ page }) => {
  test.skip(process.env.RAG_LIVE_TEST !== '1', 'Opt-in: consumes one real local model generation.');
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: "Your team's knowledge, within reach." })).toBeVisible();
  await page.getByRole('button', { name: /^Plan maintenance/ }).click();
  const answer = page.locator('.message.assistant .markdown');
  await expect(answer).toContainText('400', { timeout: 130000 });
  await expect(answer).toContainText('60');
  await expect(page.getByRole('button', { name: 'Stop generation', exact: true })).toHaveCount(0, { timeout: 130000 });
  const citation = answer.getByRole('button', { name: /^S\d+$/ }).first();
  await citation.click();
  await expect(page.locator('.source-excerpt')).toContainText('400 operating hours');
  await page.screenshot({ path: '../docs/meridian-answer.png', fullPage: true });
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.new-chat')).toHaveCSS('background-color', 'rgb(20, 24, 21)');
  await page.screenshot({ path: '../docs/meridian-dark.png', fullPage: true });
  await page.getByRole('button', { name: 'Use light theme' }).click();
});
