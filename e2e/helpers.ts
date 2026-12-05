import { expect, type Locator, type Page } from '@playwright/test';

export const MOCK_API = 'http://localhost:3000';

export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Ask the NestJS docs' })).toBeVisible();
}

export function questionBox(page: Page): Locator {
  return page.getByLabel('Ask about the NestJS documentation');
}

/** Types a question and sends it with the keyboard, like a real user. */
export async function ask(page: Page, question: string): Promise<void> {
  const box = questionBox(page);
  await box.fill(question);
  await box.press('Enter');
}
