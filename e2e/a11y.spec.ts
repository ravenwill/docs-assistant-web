import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ask, openApp } from './helpers';

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const summary = results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));
  expect(summary).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility (axe, WCAG 2.2 AA, ${scheme} mode)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    });

    test('empty state', async ({ page }) => {
      await openApp(page);
      await expectNoViolations(page);
    });

    test('answer with citations, expanded excerpt and retrieved passages', async ({ page }) => {
      await openApp(page);
      await ask(page, 'How do I register a custom provider with useFactory?');
      await expect(page.locator('.usage')).toBeVisible();
      await page.getByRole('button', { name: /Show excerpt/ }).click();
      await page.getByText('Retrieved passages (2)').click();
      await expectNoViolations(page);
    });

    test('refusal', async ({ page }) => {
      await openApp(page);
      await ask(page, 'What is the capital of France?');
      await expect(page.getByText('Not covered by the docs')).toBeVisible();
      await expectNoViolations(page);
    });

    test('error with incomplete answer', async ({ page }) => {
      await openApp(page);
      await ask(page, 'drop the connection');
      await expect(page.getByRole('alert')).toBeVisible();
      await expectNoViolations(page);
    });

    test('rate limit notice', async ({ page }) => {
      await openApp(page);
      await ask(page, 'ratelimit burst');
      await expect(page.getByRole('alert')).toContainText('Slow down a little');
      await expectNoViolations(page);
    });

    test('sources page', async ({ page }) => {
      await page.goto('/sources');
      await expect(
        page.getByRole('heading', { level: 2, name: /NestJS documentation/ }),
      ).toBeVisible();
      await expectNoViolations(page);
    });
  });
}

test.describe('keyboard and structure', () => {
  test('skip link moves focus to the main landmark', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
  });

  test('the whole flow works from the keyboard', async ({ page }) => {
    await openApp(page);
    await page.getByLabel('Ask about the NestJS documentation').focus();
    await page.keyboard.type('How do guards work?');
    await page.keyboard.press('Enter');
    await expect(page.locator('.usage')).toBeVisible();
    // Tab reaches a citation marker, Enter activates it.
    await page.getByRole('link', { name: 'Source 1', exact: true }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.source--highlight')).toBeVisible();
  });

  test('the answer region announces politely and is marked busy while streaming', async ({
    page,
  }) => {
    await openApp(page);
    await ask(page, 'slow question about providers');
    await expect(page.locator('.turn__body')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.answer')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('.turn__body')).toHaveAttribute('aria-busy', 'false', {
      timeout: 10_000,
    });
  });

  test('landmarks: banner, navigation, main, contentinfo', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText(
      'not affiliated with or endorsed by NestJS',
    );
  });
});
