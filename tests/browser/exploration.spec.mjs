import { test, expect } from '@playwright/test';

test('3D renders, destinations update, field notes and navigation work', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/webgl-ready/, { timeout: 30000 });
  await expect(page.locator('.chapter')).toHaveCount(8);
  await page.getByRole('button', { name: 'Pause motion' }).click();
  await page.locator('#worlds').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Saturn', exact: true }).click();
  await expect(page.locator('#planet-name')).toHaveText('Saturn');
  await expect(page.locator('#planet-diameter')).toHaveText('116,460 km');
  await expect(page.getByRole('button', { name: 'Saturn', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#orbit').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#orbit')).toHaveValue('360');
  await page.locator('#quality').selectOption('high');
  for (const destination of ['Earth', 'Mars', 'Neptune']) {
    await page.getByRole('button', { name: destination, exact: true }).click();
    await expect(page.locator('#planet-name')).toHaveText(destination);
  }
  await page.locator('#darkness').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Explore the event horizon' }).click();
  await expect(page.getByRole('dialog', { name: 'The event horizon' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#article')).not.toBeVisible();
  await page.getByRole('button', { name: 'Flight plan' }).click();
  await page.locator('#flight-plan').getByRole('link', { name: /Our messengers/ }).click();
  await expect(page.locator('#flight-plan')).not.toBeVisible();
  await page.getByRole('button', { name: /Voyager 1/ }).click();
  await expect(page.locator('#article-title')).toHaveText('Voyager 1');
  await page.getByRole('button', { name: 'Close field notes' }).click();
  await page.locator('#beyond').scrollIntoViewIfNeeded();
  await expect(page.locator('#chapter-label')).toContainText('BEYOND');
  await page.getByRole('link', { name: 'Explore again' }).click();
  await expect(page.locator('#chapter-label')).toContainText('ORIGIN');
  await page.screenshot({ path: 'test-results/origin.png' });
  expect(errors).toEqual([]);
});

test('reduced motion is respected and can be toggled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Resume motion' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Resume motion' }).click();
  await expect(page.getByRole('button', { name: 'Pause motion' })).toHaveAttribute('aria-pressed', 'false');
});

test('failed graphics module preserves exploration controls and readable content', async ({ page }) => {
  await page.route('**/vendor/three.module.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#render-status')).toContainText('3D is unavailable');
  await expect(page.locator('.fallback-world')).toBeVisible();
  await page.locator('#worlds').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Mars', exact: true }).click();
  await expect(page.locator('#planet-name')).toHaveText('Mars');
});

test('context loss restores the illustrated fallback', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/webgl-ready/, { timeout: 30000 });
  await page.locator('#universe').evaluate((canvas) => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await expect(page.locator('body')).not.toHaveClass(/webgl-ready/);
  await expect(page.locator('#render-status')).toContainText('3D rendering stopped');
});

test('content remains available without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.locator('h1')).toBeVisible();
  await page.locator('#missions').scrollIntoViewIfNeeded();
  await expect(page.locator('#missions-title')).toBeVisible();
  await context.close();
});
