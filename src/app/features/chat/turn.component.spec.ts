import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FIXTURES } from '../../../testing/fixtures';
import { turnFromFixture } from '../../../testing/turn';
import type { Turn } from './chat.store';
import { TurnComponent } from './turn.component';

async function render(
  turn: Turn,
  inputs: { isLast?: boolean; cooldown?: number } = {},
): Promise<{ fixture: ComponentFixture<TurnComponent>; root: HTMLElement }> {
  const fixture = TestBed.createComponent(TurnComponent);
  fixture.componentRef.setInput('turn', turn);
  fixture.componentRef.setInput('isLast', inputs.isLast ?? true);
  fixture.componentRef.setInput('cooldown', inputs.cooldown ?? 0);
  await fixture.whenStable();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('TurnComponent', () => {
  describe('answer with citations (AC-2.1, AC-2.3)', () => {
    it('shows the question, answer text, sources list and usage line', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.answer));

      expect(root.querySelector('.turn__question')?.textContent).toContain('useFactory');
      expect(root.querySelector('.markdown')?.textContent).toContain('list dependencies');
      expect(root.querySelector('.sources__title')?.textContent).toBe('Sources');
      expect(root.querySelector('.source__title a')?.getAttribute('href')).toBe(
        'https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory',
      );
      expect(root.querySelector('.usage')?.textContent).toContain('2,310 tokens in');
      expect(root.querySelector('.usage')?.textContent).toContain('$0.0079');
      expect(root.querySelector('.usage')?.textContent).toContain('estimated');
    });

    it('opens external source links in a new tab with safe attributes (M2-7)', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.answer));
      const link = root.querySelector('.source__title a');
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('turns [n] into links only once the matching citation event has arrived', async () => {
      const streaming = turnFromFixture(FIXTURES.answer, {
        status: 'streaming',
        citations: [],
        done: null,
        usage: null,
      });
      const before = await render(streaming);
      expect(before.root.querySelectorAll('a.cite')).toHaveLength(0);
      expect(before.root.querySelector('.markdown')?.textContent).toContain('[1]');

      const after = await render(turnFromFixture(FIXTURES.answer));
      expect(after.root.querySelectorAll('a.cite')).toHaveLength(2);
    });

    it('leaves an out-of-range marker as plain text (bad-marker fixture)', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.badMarker));
      const links = Array.from(root.querySelectorAll('a.cite')).map((a) => a.textContent);
      expect(links).toEqual(['[1]']);
      expect(root.querySelector('.markdown')?.textContent).toContain('globally [4].');
    });

    it('shows "-" when the API has no price for the model', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.badMarker));
      expect(root.querySelector('.usage')?.textContent).toContain('-');
      expect(root.querySelector('.usage__tag')).toBeNull();
    });

    it('expands the excerpt with the toggle and collapses it again', async () => {
      const { fixture, root } = await render(turnFromFixture(FIXTURES.answer));
      const toggle = root.querySelector<HTMLButtonElement>('.source button');
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(root.querySelector('.source__excerpt')).toBeNull();

      toggle?.click();
      await fixture.whenStable();
      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('.source__excerpt')?.textContent).toContain(
        'useFactory syntax allows for creating providers dynamically',
      );

      toggle?.click();
      await fixture.whenStable();
      expect(root.querySelector('.source__excerpt')).toBeNull();
    });

    it('highlights, opens and focuses the cited passage when a marker is activated', async () => {
      const { fixture, root } = await render(turnFromFixture(FIXTURES.answer));
      document.body.append(root);

      root.querySelector<HTMLAnchorElement>('a.cite')?.click();
      await fixture.whenStable();

      expect(root.querySelector('.source--highlight')).not.toBeNull();
      expect(root.querySelector('.source__excerpt')).not.toBeNull();
      expect(document.activeElement?.textContent).toContain('Hide excerpt');
      root.remove();
    });

    it('lists retrieved passages separately from cited sources', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.answer));
      expect(root.querySelector('.retrieved summary')?.textContent).toContain(
        'Retrieved passages (2)',
      );
    });
  });

  describe('refusal (AC-3.3)', () => {
    it('shows a distinct "Not covered by the docs" state with no citations', async () => {
      const { root } = await render(
        turnFromFixture(FIXTURES.refusal, { question: 'Capital of France?' }),
      );

      expect(root.querySelector('.notice--refusal .notice__title')?.textContent).toBe(
        'Not covered by the docs',
      );
      expect(root.querySelector('.notice--refusal')?.textContent).toContain("I can't answer that");
      expect(root.querySelector('.sources')).toBeNull();
      expect(root.querySelector('.markdown')).toBeNull();
      expect(root.querySelector('.usage')?.textContent).toContain('No model call');
      expect(root.querySelector('.usage')?.textContent).toContain('$0.00');
    });

    it('offers the closest passages when the model declined after retrieving some', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.refusalDeclined));
      expect(root.querySelector('.notice--refusal')).not.toBeNull();
      expect(root.querySelector('.retrieved summary')?.textContent).toContain(
        'Closest passages (1)',
      );
      expect(root.querySelector('.sources__list')).toBeNull();
    });
  });

  describe('loading, errors and incomplete answers (AC-1.3)', () => {
    it('shows a loading status before the first text arrives', async () => {
      const { root } = await render(
        turnFromFixture('', { status: 'streaming', answer: '', question: 'Q' }),
      );
      expect(root.querySelector('.loading')?.getAttribute('role')).toBe('status');
      expect(root.querySelector('.turn__body')?.getAttribute('aria-busy')).toBe('true');
    });

    it('marks partial text as an incomplete answer next to an alert with a retry action', async () => {
      const partial = turnFromFixture(FIXTURES.error, {
        answer: 'Guards decide whether',
        question: 'How do guards work?',
      });
      const { fixture, root } = await render(partial);

      expect(root.querySelector('.answer__label')?.textContent).toBe('Incomplete answer');
      expect(root.querySelector('.answer--incomplete')).not.toBeNull();
      expect(root.querySelector('[role="alert"] .notice__title')?.textContent).toBe(
        'The model took too long',
      );
      expect(root.querySelector('.notice__ref')?.textContent).toContain('5d2b7c11');
      expect(root.querySelector('.usage')).toBeNull();

      let retried = 0;
      fixture.componentInstance.retry.subscribe(() => retried++);
      root.querySelector<HTMLButtonElement>('[role="alert"] button')?.click();
      expect(retried).toBe(1);
    });

    it('disables retry during a rate-limit cooldown and shows the countdown', async () => {
      const limited = turnFromFixture('', {
        status: 'error',
        question: 'Q',
        error: {
          code: 'rate_limited',
          message: 'Too many requests.',
          retryable: true,
          requestId: 'r',
          retryAfterSeconds: 37,
          status: 429,
        },
      });
      const { root } = await render(limited, { cooldown: 12 });
      const button = root.querySelector<HTMLButtonElement>('[role="alert"] button');
      expect(root.querySelector('.notice__title')?.textContent).toBe('Slow down a little');
      expect(button?.disabled).toBe(true);
      expect(button?.textContent).toContain('Retry in 12 s');
    });

    it('does not offer retry for the daily budget error', async () => {
      const budget = turnFromFixture('', {
        status: 'error',
        question: 'Q',
        error: {
          code: 'budget_exceeded',
          message: 'x',
          retryable: false,
          requestId: 'r',
          retryAfterSeconds: 3600,
          status: 429,
        },
      });
      const { root } = await render(budget);
      expect(root.querySelector('.notice__title')?.textContent).toBe('Temporarily unavailable');
      expect(root.querySelector('[role="alert"] button')).toBeNull();
    });

    it('only the newest failed turn can be retried', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.error), { isLast: false });
      expect(root.querySelector('[role="alert"] button')).toBeNull();
    });

    it('says when the user stopped the answer and offers to ask again', async () => {
      const { root } = await render(
        turnFromFixture('', { status: 'stopped', answer: 'Part', question: 'Q' }),
      );
      expect(root.textContent).toContain('Stopped before the answer finished.');
      expect(root.querySelector('.answer__label')?.textContent).toBe('Incomplete answer');
      expect(root.querySelector('.note button')?.textContent).toContain('Ask again');
    });

    it('notes a truncated answer', async () => {
      const { root } = await render(turnFromFixture(FIXTURES.truncated));
      expect(root.querySelector('.note')?.textContent).toContain('Answer was cut off.');
    });
  });

  it('never renders model HTML as markup', async () => {
    const hostile = turnFromFixture(FIXTURES.answer, {
      answer:
        '<img src=x onerror="document.title=\'pwned\'"><script>document.title="pwned"</script>hi',
    });
    const { root } = await render(hostile);
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.markdown script')).toBeNull();
    expect(document.title).not.toBe('pwned');
  });
});
