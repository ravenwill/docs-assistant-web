import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test.describe('sources and licence page', () => {
  test('is reachable from the footer and shows licence, attribution and pages', async ({
    page,
  }) => {
    await openApp(page);
    await page.getByRole('contentinfo').getByRole('link', { name: 'Sources and licence' }).click();

    await expect(page).toHaveURL(/\/sources$/);
    await expect(
      page.getByRole('heading', { level: 2, name: 'NestJS documentation (subset)' }),
    ).toBeVisible();
    await expect(page.getByText('used under the MIT License')).toBeVisible();
    await expect(page.getByRole('link', { name: 'MIT' })).toHaveAttribute(
      'href',
      'https://github.com/nestjs/docs.nestjs.com/blob/master/LICENSE',
    );
    await expect(page.getByText('Stub (canned answers)')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Guards/ })).toHaveAttribute(
      'href',
      'https://docs.nestjs.com/guards',
    );
  });

  test('shows an error with retry when the API is unreachable', async ({ page }) => {
    await page.route('**/api/sources', (route) => route.abort('connectionrefused'));
    await page.goto('/sources');
    await expect(page.getByRole('alert')).toContainText('Cannot reach the server');

    await page.unroute('**/api/sources');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: 'NestJS documentation (subset)' }),
    ).toBeVisible();
  });

  test('unknown routes go back to the assistant', async ({ page }) => {
    await page.goto('/nope/nothing');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ask the NestJS docs' }),
    ).toBeVisible();
  });
});
