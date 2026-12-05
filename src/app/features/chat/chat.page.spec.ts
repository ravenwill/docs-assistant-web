import { TestBed } from '@angular/core/testing';
import { ChatStreamService } from '../../core/api/chat-stream.service';
import { eventsFrom, fromEvents } from '../../../testing/events';
import { FIXTURES } from '../../../testing/fixtures';
import { ChatPage } from './chat.page';

function setup(fixtureText: string): {
  stream: ReturnType<typeof vi.fn>;
  root: HTMLElement;
  fixture: ReturnType<typeof TestBed.createComponent<ChatPage>>;
} {
  const stream = vi.fn(() => fromEvents(eventsFrom(fixtureText)));
  TestBed.configureTestingModule({
    providers: [{ provide: ChatStreamService, useValue: { stream } }],
  });
  const fixture = TestBed.createComponent(ChatPage);
  return { stream, fixture, root: fixture.nativeElement as HTMLElement };
}

describe('ChatPage', () => {
  it('shows an empty state with example questions (M4-5)', async () => {
    const { fixture, root } = setup(FIXTURES.answer);
    await fixture.whenStable();

    expect(root.querySelector('h1')?.textContent).toBe('Ask the NestJS docs');
    const examples = Array.from(root.querySelectorAll('.empty__examples button')).map((b) =>
      b.textContent.trim(),
    );
    expect(examples).toHaveLength(3);
    expect(root.querySelector('.turn')).toBeNull();
    expect(root.textContent).not.toContain('New conversation');
  });

  it('asks an example question when it is clicked and then hides the empty state', async () => {
    const { fixture, root, stream } = setup(FIXTURES.answer);
    await fixture.whenStable();

    root.querySelector<HTMLButtonElement>('.empty__examples button')?.click();
    await fixture.whenStable();
    await fixture.whenStable();

    expect(stream).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.empty')).toBeNull();
    expect(root.querySelector('.turn .markdown')?.textContent).toContain('useFactory');
    expect(root.querySelector('.usage')).not.toBeNull();
  });

  it('asks from the composer, shows a refusal, and starts a new conversation on request', async () => {
    const { fixture, root } = setup(FIXTURES.refusal);
    await fixture.whenStable();

    const textarea = root.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'What is the capital of France?';
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    textarea.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    await fixture.whenStable();

    expect(root.querySelector('.turn__question')?.textContent).toContain('capital of France');
    expect(root.querySelector('.notice--refusal .notice__title')?.textContent).toBe(
      'Not covered by the docs',
    );
    expect(textarea.value).toBe('');

    const reset = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent.includes('New conversation'),
    );
    reset?.click();
    await fixture.whenStable();
    expect(root.querySelector('.turn')).toBeNull();
    expect(root.querySelector('.empty')).not.toBeNull();
  });
});
