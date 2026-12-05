import { expect, test, type Page } from '@playwright/test';
import { ask, openApp, questionBox } from './helpers';

/** Collects the JSON bodies of POST /api/chat requests the page makes. */
function recordChatRequests(page: Page): { messages: { role: string; content: string }[] }[] {
  const bodies: { messages: { role: string; content: string }[] }[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/chat')) {
      bodies.push(request.postDataJSON() as (typeof bodies)[number]);
    }
  });
  return bodies;
}

test.describe('US-1 ask a question and get a streamed answer', () => {
  test('streams the answer, then shows citations, sources and the usage line', async ({ page }) => {
    await openApp(page);
    await ask(page, 'How do I register a custom provider with useFactory?');

    await expect(page.locator('.markdown')).toContainText('Register it with');
    await expect(page.locator('.usage')).toContainText('2,310 tokens in');
    await expect(page.locator('.usage')).toContainText('$0.0079');
    await expect(page.locator('.usage')).toContainText('estimated');
    // AC-1.2: the input is usable again and focused.
    await expect(questionBox(page)).toBeEnabled();
    await expect(questionBox(page)).toBeFocused();
    await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  });

  test('renders the answer progressively, not all at once (AC-1.1)', async ({ page }) => {
    await openApp(page);
    await ask(page, 'slow question about providers');

    await expect(page.locator('.markdown')).toContainText('Register it with');
    // Text is on screen while the request is still running: Stop is shown and no usage yet.
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    await expect(page.locator('.usage')).toHaveCount(0);
    await expect(page.locator('.usage')).toBeVisible({ timeout: 10_000 });
  });

  test('Stop ends the stream and does not present a half answer as complete', async ({ page }) => {
    await openApp(page);
    await ask(page, 'slow question about providers');
    await expect(page.locator('.markdown')).toContainText('Register it with');
    await page.getByRole('button', { name: 'Stop' }).click();

    await expect(page.getByText('Stopped before the answer finished.')).toBeVisible();
    await expect(page.getByText('Incomplete answer')).toBeVisible();
    await expect(page.locator('.usage')).toHaveCount(0);
    await expect(questionBox(page)).toBeEnabled();
  });

  test('example questions on the empty state ask the question', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'How do guards work?' }).click();
    await expect(page.locator('.turn__question')).toContainText('How do guards work?');
    await expect(page.locator('.markdown')).toContainText('Register it with');
    await expect(page.locator('.empty')).toHaveCount(0);
  });

  test('blocks an empty question and sends nothing (AC-1.4)', async ({ page }) => {
    const requests = recordChatRequests(page);
    await openApp(page);
    await questionBox(page).fill('   ');
    await questionBox(page).press('Enter');

    await expect(page.getByRole('alert')).toHaveText('Please enter a question.');
    expect(requests).toHaveLength(0);
  });

  test('blocks a question over 500 characters and sends nothing (AC-1.5)', async ({ page }) => {
    const requests = recordChatRequests(page);
    await openApp(page);
    await questionBox(page).fill('x'.repeat(501));

    await expect(page.getByRole('alert')).toContainText('limited to 500 characters');
    await expect(page.getByText('501 / 500')).toBeVisible();
    await questionBox(page).press('Enter');
    expect(requests).toHaveLength(0);
  });

  test('Shift+Enter adds a new line instead of sending', async ({ page }) => {
    const requests = recordChatRequests(page);
    await openApp(page);
    await questionBox(page).fill('line one');
    await questionBox(page).press('Shift+Enter');
    await questionBox(page).pressSequentially('line two');

    await expect(questionBox(page)).toHaveValue('line one\nline two');
    expect(requests).toHaveLength(0);
  });
});

test.describe('US-2 citations', () => {
  test('markers link to sources and activating one opens and highlights the passage (AC-2.3)', async ({
    page,
  }) => {
    await openApp(page);
    await ask(page, 'How do I register a custom provider with useFactory?');
    await expect(page.locator('.usage')).toBeVisible();

    const source = page.getByRole('link', { name: /Custom providers/ });
    await expect(source).toHaveAttribute(
      'href',
      'https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory',
    );
    await expect(source).toHaveAttribute('target', '_blank');
    await expect(source).toHaveAttribute('rel', 'noopener noreferrer');

    await page.getByRole('link', { name: 'Source 1', exact: true }).first().click();
    await expect(page.locator('.source--highlight')).toBeVisible();
    await expect(
      page.getByText('The useFactory syntax allows for creating providers'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Hide excerpt/ })).toBeFocused();
  });

  test('the excerpt can be expanded and collapsed with the keyboard', async ({ page }) => {
    await openApp(page);
    await ask(page, 'How do I register a custom provider with useFactory?');
    const toggle = page.getByRole('button', { name: /Show excerpt/ });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('The useFactory syntax allows')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('The useFactory syntax allows')).toHaveCount(0);
  });

  test('a marker without a matching citation stays plain text', async ({ page }) => {
    await openApp(page);
    await ask(page, 'what are pipes? marker check');

    await expect(page.locator('.usage')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Source 1', exact: true })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Source 4', exact: true })).toHaveCount(0);
    await expect(page.locator('.markdown')).toContainText('globally [4].');
    await expect(page.locator('.usage')).toContainText('-');
  });

  test('lists retrieved passages separately from the cited sources', async ({ page }) => {
    await openApp(page);
    await ask(page, 'How do I register a custom provider with useFactory?');
    await page.getByText('Retrieved passages (2)').click();
    await expect(page.getByRole('link', { name: /Injection scopes/ })).toBeVisible();
  });

  test('never turns hostile model output into markup or unsafe links', async ({ page }) => {
    await openApp(page);
    await ask(page, 'xss attempt');
    await expect(page.locator('.usage')).toBeVisible();

    await expect(page.locator('.markdown img, .markdown script')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
    ).toBeUndefined();
    await expect(page.getByRole('link', { name: 'ok' })).toHaveAttribute(
      'href',
      'https://docs.nestjs.com/guards',
    );
    await expect(page.getByRole('link', { name: 'click' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'plain' })).toHaveCount(0);
    await expect(page.locator('.markdown')).toContainText('click');
  });
});

test.describe('US-3 refusal', () => {
  test('shows "Not covered by the docs" with no citations (AC-3.1, AC-3.3)', async ({ page }) => {
    await openApp(page);
    await ask(page, 'What is the capital of France?');

    await expect(page.getByText('Not covered by the docs')).toBeVisible();
    await expect(page.getByText("I can't answer that from the NestJS documentation")).toBeVisible();
    await expect(page.locator('.sources')).toHaveCount(0);
    await expect(page.locator('a.cite')).toHaveCount(0);
    await expect(page.locator('.usage')).toContainText('No model call');
  });

  test('offers the closest passages when the model declined', async ({ page }) => {
    await openApp(page);
    await ask(page, 'declined question');

    await expect(page.getByText('Not covered by the docs')).toBeVisible();
    await page.getByText('Closest passages (1)').click();
    await expect(page.getByRole('link', { name: /Serverless/ })).toBeVisible();
  });
});

test.describe('failure states', () => {
  test('upstream error after the stream started: alert, request id, retry (AC-1.3)', async ({
    page,
  }) => {
    const requests = recordChatRequests(page);
    await openApp(page);
    await ask(page, 'timeout please');

    await expect(page.getByRole('alert')).toContainText('The model took too long');
    await expect(page.getByRole('alert')).toContainText('Reference: 5d2b7c11');
    await expect(page.locator('.usage')).toHaveCount(0);

    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('alert')).toContainText('The model took too long');
    expect(requests).toHaveLength(2);
    expect(requests[1]?.messages.at(-1)?.content).toBe('timeout please');
    await expect(page.locator('.turn')).toHaveCount(1);
  });

  test('connection cut mid-answer shows an error and marks the text incomplete', async ({
    page,
  }) => {
    await openApp(page);
    await ask(page, 'drop the connection');

    await expect(page.getByRole('alert')).toContainText('Connection lost');
    await expect(page.getByText('Incomplete answer')).toBeVisible();
    await expect(page.locator('.markdown')).toContainText('Register it with');
    await expect(page.locator('.usage')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  test('network failure: friendly error and retry works once the network is back', async ({
    page,
  }) => {
    await page.route('**/api/chat', (route) => route.abort('connectionrefused'));
    await openApp(page);
    await ask(page, 'How do guards work?');
    await expect(page.getByRole('alert')).toContainText('Cannot reach the server');

    await page.unroute('**/api/chat');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('.usage')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('rate limit: friendly message, countdown, input unblocked afterwards (AC-5.1)', async ({
    page,
  }) => {
    await openApp(page);
    await ask(page, 'ratelimit burst');

    await expect(page.getByRole('alert')).toContainText('Slow down a little');
    await expect(page.getByRole('alert')).toContainText('3 seconds');
    const send = page.getByRole('button', { name: /^Wait \d s$/ });
    await expect(send).toBeDisabled();
    await expect(page.getByRole('button', { name: /^Retry in \d s$/ })).toBeDisabled();

    await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeEnabled({
      timeout: 8000,
    });
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  });

  test('daily budget exhausted: clear message and no retry button', async ({ page }) => {
    await openApp(page);
    await ask(page, 'budget check');

    await expect(page.getByRole('alert')).toContainText('Temporarily unavailable');
    await expect(page.getByRole('alert')).toContainText('60 minutes');
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0);
    await expect(questionBox(page)).toBeEnabled();
  });

  test('a request the API rejects shows its safe message', async ({ page }) => {
    await openApp(page);
    await ask(page, 'invalid body');
    await expect(page.getByRole('alert')).toContainText('The question was not accepted');
    await expect(page.getByRole('alert')).toContainText('messages[0].content is not accepted.');
  });

  test('a truncated answer is labelled', async ({ page }) => {
    await openApp(page);
    await ask(page, 'truncated answer please');
    await expect(page.getByText('Answer was cut off.')).toBeVisible();
  });
});

test.describe('US-8 follow-ups', () => {
  test('sends the earlier turn as history, and New conversation / reload clear it', async ({
    page,
  }) => {
    const requests = recordChatRequests(page);
    await openApp(page);
    await ask(page, 'How do I register a custom provider with useFactory?');
    await expect(page.locator('.usage')).toBeVisible();
    await ask(page, 'what about async factories?');
    await expect(page.locator('.turn')).toHaveCount(2);
    await expect(page.locator('.usage')).toHaveCount(2);

    expect(requests).toHaveLength(2);
    expect(requests[0]?.messages).toHaveLength(1);
    expect(requests[1]?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(requests[1]?.messages[1]?.content).toContain('useFactory');
    expect(requests[1]?.messages[2]?.content).toBe('what about async factories?');

    await page.getByRole('button', { name: 'New conversation' }).click();
    await expect(page.locator('.turn')).toHaveCount(0);
    await expect(page.locator('.empty')).toBeVisible();

    await ask(page, 'How do guards work?');
    await expect(page.locator('.usage')).toBeVisible();
    expect(requests[2]?.messages).toHaveLength(1);

    await page.reload();
    await expect(page.locator('.turn')).toHaveCount(0);
  });
});

test.describe('layout', () => {
  test('has no horizontal scrolling with a long answer, code and a long question', async ({
    page,
  }) => {
    await openApp(page);
    await ask(page, 'slow? ' + 'longword'.repeat(40));
    await expect(page.locator('.turn')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
