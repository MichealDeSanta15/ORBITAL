import { test, expect } from '@playwright/test';

/**
 * End-to-end smoke tests for the two shipped pages.
 *
 * These run against `public/` via `scripts/serve.mjs` in CI (Playwright's own
 * image has WebGL through SwiftShader, so the real Three.js path is exercised).
 * Keep selectors in sync with index.html / explore.html — the jsdom harness in
 * scripts/check.mjs covers the same surface faster and locally.
 */

test('story page boots, then the atlas and inspector respond', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await expect(page.locator('#boot')).toHaveClass(/done/, { timeout: 30000 });
  await expect(page.locator('#rail-list button')).toHaveCount(10);

  // Atlas: every body is listed and Saturn drives the inspector.
  await page.locator('#atlas').scrollIntoViewIfNeeded();
  const saturn = page.locator('#atlas-groups button[data-body="saturn"]');
  await saturn.click();
  await expect(page.locator('#body-name')).toHaveText('Saturn');
  await expect(saturn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#body-stats .stat')).toHaveCount(4);

  // Weight calculator recalculates from the selected world's gravity.
  const before = await page.locator('#weight-value').textContent();
  await page.locator('#weight-input').fill('120');
  await expect(page.locator('#weight-value')).not.toHaveText(before ?? '');

  // Field note opens as a modal dialog and closes with Escape.
  await page.locator('[data-article="horizon"]').first().click();
  await expect(page.locator('#article')).toBeVisible();
  await expect(page.locator('#article-title')).not.toBeEmpty();
  await expect(page.locator('#article-body p').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#article')).not.toBeVisible();

  expect(errors).toEqual([]);
});

test('orrery, scale ladder and quiz are interactive', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveClass(/done/, { timeout: 30000 });

  // Orrery accepts a date and reports the orbital state for it.
  const orreryDate = page.locator('#orrery-date');
  await expect(orreryDate).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await orreryDate.fill('2030-07-04');
  await orreryDate.dispatchEvent('change');
  await expect(orreryDate).toHaveValue('2030-07-04');
  await expect(page.locator('#orrery-focus')).not.toBeEmpty();

  // Ladder slider moves the card across its ten rungs.
  await page.locator('#ladder').scrollIntoViewIfNeeded();
  const label = page.locator('#ladder-label');
  const first = await label.textContent();
  await page.locator('#ladder-slider').evaluate((input) => {
    input.value = '8';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(label).not.toHaveText(first ?? '');
  await expect(page.locator('#ladder-bar-fill')).toBeVisible();

  // Quiz: answering reveals an explanation and scores one question.
  await page.locator('#quiz').scrollIntoViewIfNeeded();
  await expect(page.locator('#quiz .quiz-q')).toHaveCount(10);
  await page.locator('#quiz button[data-a="0"]').first().click();
  await expect(page.locator('#quiz .quiz-why.show')).toHaveCount(1);
  await expect(page.locator('#score-total')).toHaveText('1');
});

test('command palette opens, filters and closes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveClass(/done/, { timeout: 30000 });

  await page.locator('#search-open').click();
  await expect(page.locator('#palette')).toBeVisible();
  const results = page.locator('#palette-results li');
  expect(await results.count()).toBeGreaterThan(5);

  await page.locator('#palette-search').fill('titan');
  await expect(results.first()).toContainText(/titan/i);

  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).not.toBeVisible();
});

test('free-flight page targets a world and steps through the system', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/explore.html');
  await expect(page.locator('#flight')).toBeVisible();
  await expect(page.locator('#hud-target')).toHaveText('SYSTEM');
  await expect(page.locator('#picker-body button[data-target]').first()).toBeVisible();

  const mars = page.locator('#picker-body button[data-target="mars"]');
  await mars.scrollIntoViewIfNeeded();
  await mars.click();
  await expect(page.locator('#target-name')).toHaveText('Mars');
  await expect(page.locator('#hud-target')).toHaveText('MARS');
  await expect(mars).toHaveAttribute('aria-pressed', 'true');

  // Filter narrows the targeting computer.
  await page.locator('#picker-filter').fill('jup');
  const visible = page.locator('#picker-body button[data-target]:visible');
  expect(await visible.count()).toBeLessThan(8);
  await page.locator('#picker-filter').fill('');

  // Stepping keeps moving through the ordered list.
  const beforeStep = await page.locator('#target-name').textContent();
  await page.locator('#btn-next').click();
  await expect(page.locator('#target-name')).not.toHaveText(beforeStep ?? '');

  // Back to the system view.
  await page.locator('#btn-system').click();
  await expect(page.locator('#hud-target')).toHaveText('SYSTEM');

  expect(errors).toEqual([]);
});

test('content survives without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173/');

  await expect(page.locator('h1')).toBeVisible();
  await page.locator('#missions').scrollIntoViewIfNeeded();
  await expect(page.locator('#mission-grid .mission-card').first()).toBeVisible();

  await context.close();
});

test('reduced motion starts paused and can be resumed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#boot')).toHaveClass(/done/, { timeout: 30000 });

  const toggle = page.locator('#motion-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

test('WebGL failure still leaves the story readable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
      if (String(type).includes('webgl')) return null;
      return original.call(this, type, ...rest);
    };
  });

  await page.goto('/');
  await expect(page.locator('#render-status')).toContainText(/unavailable|no webgl|3D/i, {
    timeout: 30000,
  });

  // Core content is still interactive without a renderer.
  await page.locator('#atlas').scrollIntoViewIfNeeded();
  await page.locator('#atlas-groups button[data-body="jupiter"]').click();
  await expect(page.locator('#body-name')).toHaveText('Jupiter');
});
