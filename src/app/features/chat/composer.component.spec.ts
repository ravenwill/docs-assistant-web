import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Composer } from './composer.component';

interface Harness {
  fixture: ComponentFixture<Composer>;
  root: HTMLElement;
  submitted: string[];
  stopped: () => number;
  textarea: () => HTMLTextAreaElement;
  type: (value: string) => Promise<void>;
  press: (key: string, init?: KeyboardEventInit) => KeyboardEvent;
}

async function setup(inputs: { busy?: boolean; cooldown?: number } = {}): Promise<Harness> {
  const fixture = TestBed.createComponent(Composer);
  fixture.componentRef.setInput('busy', inputs.busy ?? false);
  fixture.componentRef.setInput('cooldown', inputs.cooldown ?? 0);
  const submitted: string[] = [];
  let stops = 0;
  fixture.componentInstance.submitted.subscribe((value) => submitted.push(value));
  fixture.componentInstance.stopped.subscribe(() => stops++);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const textarea = () => root.querySelector<HTMLTextAreaElement>('textarea')!;
  return {
    fixture,
    root,
    submitted,
    stopped: () => stops,
    textarea,
    async type(value) {
      textarea().value = value;
      textarea().dispatchEvent(new Event('input'));
      await fixture.whenStable();
    },
    press(key, init = {}) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      textarea().dispatchEvent(event);
      return event;
    },
  };
}

describe('Composer', () => {
  it('has a visible label tied to the textarea (accessibility)', async () => {
    const { root } = await setup();
    const label = root.querySelector('label');
    expect(label?.getAttribute('for')).toBe('da-question');
    expect(root.querySelector('textarea')?.id).toBe('da-question');
  });

  it('submits the trimmed question on Enter and clears the box', async () => {
    const h = await setup();
    await h.type('  How do guards work?  ');
    const event = h.press('Enter');
    await h.fixture.whenStable();

    expect(h.submitted).toEqual(['How do guards work?']);
    expect(event.defaultPrevented).toBe(true);
    expect(h.textarea().value).toBe('');
  });

  it('submits with the Ask button', async () => {
    const h = await setup();
    await h.type('Q');
    h.root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    expect(h.submitted).toEqual(['Q']);
  });

  it('keeps Shift+Enter for a new line', async () => {
    const h = await setup();
    await h.type('line one');
    const event = h.press('Enter', { shiftKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(h.submitted).toEqual([]);
  });

  it('does not send an empty or whitespace-only question and says one is required (AC-1.4)', async () => {
    const h = await setup();
    h.press('Enter');
    await h.fixture.whenStable();
    expect(h.submitted).toEqual([]);
    expect(h.root.querySelector('[role="alert"]')?.textContent).toContain(
      'Please enter a question.',
    );

    await h.type('   ');
    h.press('Enter');
    await h.fixture.whenStable();
    expect(h.submitted).toEqual([]);
    expect(h.textarea().getAttribute('aria-invalid')).toBe('true');
  });

  it('clears the "required" message as soon as the user types', async () => {
    const h = await setup();
    h.press('Enter');
    await h.fixture.whenStable();
    await h.type('a');
    expect(h.root.querySelector('[role="alert"]')).toBeNull();
  });

  it('blocks a question over 500 characters with a message and a counter (AC-1.5)', async () => {
    const h = await setup();
    await h.type('x'.repeat(501));
    expect(h.root.querySelector('[role="alert"]')?.textContent).toContain(
      'limited to 500 characters',
    );
    expect(h.root.querySelector('.composer__count--over')?.textContent).toContain('501 / 500');

    h.press('Enter');
    expect(h.submitted).toEqual([]);

    await h.type('x'.repeat(500));
    expect(h.root.querySelector('[role="alert"]')).toBeNull();
    h.press('Enter');
    expect(h.submitted).toEqual(['x'.repeat(500)]);
  });

  it('disables the box and shows Stop while an answer streams', async () => {
    const h = await setup({ busy: true });
    expect(h.textarea().disabled).toBe(true);
    expect(h.root.querySelector('button[type="submit"]')).toBeNull();
    h.root.querySelector<HTMLButtonElement>('button.btn--secondary')?.click();
    expect(h.stopped()).toBe(1);
  });

  it('refuses to send during a rate-limit cooldown and shows the wait on the button', async () => {
    const h = await setup({ cooldown: 12 });
    const button = h.root.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain('Wait 12 s');

    await h.type('Q');
    h.press('Enter');
    expect(h.submitted).toEqual([]);
  });

  it('describes the keyboard shortcut for assistive technology', async () => {
    const { root } = await setup();
    const describedBy = root.querySelector('textarea')?.getAttribute('aria-describedby');
    expect(describedBy).toBe('da-question-help');
    expect(root.querySelector('#da-question-help')?.textContent).toContain('Enter sends');
  });
});
