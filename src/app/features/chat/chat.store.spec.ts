import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import { ChatStreamService } from '../../core/api/chat-stream.service';
import type { ChatEvent, ChatMessage } from '../../core/api/contract';
import { eventsFrom, fromEvents } from '../../../testing/events';
import { FIXTURES } from '../../../testing/fixtures';
import { ChatStore, buildMessages, type Turn } from './chat.store';

type StreamFn = (
  messages: readonly ChatMessage[],
  signal: AbortSignal,
) => AsyncGenerator<ChatEvent, void, undefined>;

function setup(streamFn: StreamFn): {
  store: ChatStore;
  stream: ReturnType<typeof vi.fn<StreamFn>>;
} {
  const stream = vi.fn<StreamFn>(streamFn);
  TestBed.configureTestingModule({
    providers: [{ provide: ChatStreamService, useValue: { stream } }],
  });
  return { store: TestBed.inject(ChatStore), stream };
}

const answer = () => fromEvents(eventsFrom(FIXTURES.answer));

function lastTurn(store: ChatStore): Turn {
  const turn = store.turns().at(-1);
  if (!turn) {
    throw new Error('no turns');
  }
  return turn;
}

describe('ChatStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('streams an answer into a finished turn with citations and usage', async () => {
    const { store } = setup(answer);
    const sent = await store.send('  How do I register a custom provider with useFactory?  ');

    expect(sent).toBe(true);
    const turn = lastTurn(store);
    expect(turn.question).toBe('How do I register a custom provider with useFactory?');
    expect(turn.status).toBe('done');
    expect(turn.answer).toContain('list dependencies in `inject` [1]');
    expect(turn.citations.map((c) => c.index)).toEqual([1]);
    expect(turn.retrieved).toHaveLength(2);
    expect(turn.usage?.costUsd).toBe(0.0079);
    expect(turn.done?.finishReason).toBe('answered');
    expect(store.busy()).toBe(false);
    expect(store.canSend()).toBe(true);
  });

  it('is busy and blocks a second question while streaming, then re-enables (AC-1.2)', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { store, stream } = setup(async function* () {
      yield* eventsFrom(FIXTURES.answer).slice(0, 2);
      await gate;
      yield* eventsFrom(FIXTURES.answer).slice(2);
    });

    const pending = store.send('First?');
    await Promise.resolve();
    expect(store.busy()).toBe(true);
    expect(await store.send('Second?')).toBe(false);
    expect(stream).toHaveBeenCalledTimes(1);

    release();
    await pending;
    expect(store.busy()).toBe(false);
  });

  it('does not send empty, whitespace-only or over-long questions (AC-1.4, AC-1.5)', async () => {
    const { store, stream } = setup(answer);
    expect(await store.send('')).toBe(false);
    expect(await store.send('   \n  ')).toBe(false);
    expect(await store.send('x'.repeat(501))).toBe(false);
    expect(stream).not.toHaveBeenCalled();
    expect(store.turns()).toHaveLength(0);
    expect(await store.send('x'.repeat(500))).toBe(true);
  });

  it('keeps a partial answer but marks the turn as failed on a mid-stream error (AC-1.3)', async () => {
    const events = [
      ...eventsFrom(FIXTURES.answer).slice(0, 3),
      ...eventsFrom(FIXTURES.error).slice(1),
    ];
    const { store } = setup(() => fromEvents(events));
    await store.send('How do guards work?');

    const turn = lastTurn(store);
    expect(turn.status).toBe('error');
    expect(turn.error).toMatchObject({ code: 'upstream_timeout', retryable: true });
    expect(turn.answer).toBe(
      'Register it with `provide` and `useFactory`, and list dependencies in `inject` [1]. ',
    );
    expect(turn.done).toBeNull();
    expect(turn.usage).toBeNull();
  });

  it('records client-side failures: network error and lost connection', async () => {
    const { store } = setup(() => fromEvents([], ApiError.client('network_error')));
    await store.send('Q1');
    expect(lastTurn(store).error?.code).toBe('network_error');

    TestBed.resetTestingModule();
    const second = setup(() =>
      fromEvents(eventsFrom(FIXTURES.answer).slice(0, 2), ApiError.client('connection_lost')),
    );
    await second.store.send('Q2');
    expect(lastTurn(second.store)).toMatchObject({
      status: 'error',
      error: { code: 'connection_lost' },
    });
  });

  it('turns an unexpected exception into a retryable error instead of crashing', async () => {
    const { store } = setup(() => fromEvents([], new RangeError('boom')));
    await store.send('Q');
    expect(lastTurn(store).status).toBe('error');
    expect(lastTurn(store).error?.code).toBe('unexpected_response');
  });

  describe('rate limit (AC-5.1 UI side)', () => {
    const limited = () =>
      fromEvents(
        [],
        new ApiError({
          code: 'rate_limited',
          message: 'Too many requests.',
          retryable: true,
          requestId: 'r',
          retryAfterSeconds: 3,
          status: 429,
        }),
      );

    it('starts a countdown from Retry-After, blocks sending, and unblocks at zero', async () => {
      vi.useFakeTimers();
      const { store } = setup(limited);
      await store.send('Q');

      expect(lastTurn(store).error?.code).toBe('rate_limited');
      expect(store.cooldown()).toBe(3);
      expect(store.canSend()).toBe(false);
      expect(await store.send('another')).toBe(false);

      vi.advanceTimersByTime(2000);
      expect(store.cooldown()).toBe(1);
      vi.advanceTimersByTime(1000);
      expect(store.cooldown()).toBe(0);
      expect(store.canSend()).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('falls back to a default wait when Retry-After is missing', async () => {
      vi.useFakeTimers();
      const { store } = setup(() =>
        fromEvents(
          [],
          new ApiError({
            code: 'rate_limited',
            message: 'x',
            retryable: true,
            requestId: null,
            retryAfterSeconds: null,
            status: 429,
          }),
        ),
      );
      await store.send('Q');
      expect(store.cooldown()).toBe(30);
    });

    it('retry re-asks the same question once the cooldown is over', async () => {
      vi.useFakeTimers();
      let calls = 0;
      const { store, stream } = setup(() => (++calls === 1 ? limited() : answer()));
      await store.send('Same question?');
      expect(await store.retry()).toBe(false);

      vi.advanceTimersByTime(3000);
      expect(await store.retry()).toBe(true);
      expect(store.turns()).toHaveLength(1);
      expect(lastTurn(store).status).toBe('done');
      expect(stream.mock.calls[1]?.[0].at(-1)?.content).toBe('Same question?');
    });
  });

  it('budget_exceeded is reported without a countdown', async () => {
    const { store } = setup(() =>
      fromEvents(
        [],
        new ApiError({
          code: 'budget_exceeded',
          message: 'x',
          retryable: false,
          requestId: 'r',
          retryAfterSeconds: 3600,
          status: 429,
        }),
      ),
    );
    await store.send('Q');
    expect(lastTurn(store).error?.code).toBe('budget_exceeded');
    expect(store.cooldown()).toBe(0);
  });

  it('stop() ends the stream and marks the turn stopped, not complete', async () => {
    const { store } = setup(async function* (_messages, signal) {
      yield* eventsFrom(FIXTURES.answer).slice(0, 2);
      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
        }
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    });
    const pending = store.send('Q');
    await Promise.resolve();
    await Promise.resolve();
    store.stop();
    await pending;

    const turn = lastTurn(store);
    expect(turn.status).toBe('stopped');
    expect(turn.done).toBeNull();
    expect(store.canSend()).toBe(true);
  });

  it('retry() on a failed turn replaces it rather than adding a second one', async () => {
    let calls = 0;
    const { store } = setup(() =>
      ++calls === 1 ? fromEvents([], ApiError.client('network_error')) : answer(),
    );
    await store.send('Q?');
    expect(lastTurn(store).status).toBe('error');

    await store.retry();
    expect(store.turns()).toHaveLength(1);
    expect(lastTurn(store).status).toBe('done');
  });

  it('retry() does nothing when the last turn succeeded', async () => {
    const { store, stream } = setup(answer);
    await store.send('Q?');
    expect(await store.retry()).toBe(false);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('newConversation() clears all turns (AC-8.2 reload behaviour is the same: no persistence)', async () => {
    const { store } = setup(answer);
    await store.send('Q?');
    store.newConversation();
    expect(store.turns()).toHaveLength(0);
  });

  it('sends earlier finished turns as history for follow-ups (AC-8.1)', async () => {
    const { store, stream } = setup(answer);
    await store.send('First question');
    await store.send('what about X in that case?');

    const messages = stream.mock.calls[1]?.[0];
    expect(messages?.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages?.[0]?.content).toBe('First question');
    expect(messages?.[1]?.content).toContain('useFactory');
    expect(messages?.[2]?.content).toBe('what about X in that case?');
  });
});

describe('buildMessages', () => {
  function turn(id: number, status: Turn['status'], answerText: string): Turn {
    return {
      id,
      question: `q${id}`,
      answer: answerText,
      model: null,
      retrieved: [],
      citations: [],
      usage: null,
      done: null,
      status,
      error: null,
    };
  }

  it('skips failed, stopped and empty turns', () => {
    const messages = buildMessages(
      [
        turn(1, 'error', 'partial'),
        turn(2, 'stopped', 'partial'),
        turn(3, 'done', ''),
        turn(4, 'done', 'ok'),
      ],
      'next',
    );
    expect(messages).toEqual([
      { role: 'user', content: 'q4' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'next' },
    ]);
  });

  it('keeps only the newest 10 messages and the last one is the new question (AC-8.3)', () => {
    const turns = Array.from({ length: 8 }, (_, i) => turn(i + 1, 'done', `a${i + 1}`));
    const messages = buildMessages(turns, 'new');
    expect(messages).toHaveLength(10);
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'new' });
    expect(messages[0]).toEqual({ role: 'assistant', content: 'a4' });
  });

  it('caps assistant content at the API limit of 2000 characters', () => {
    const messages = buildMessages([turn(1, 'done', 'a'.repeat(5000))], 'next');
    expect(messages[1]?.content).toHaveLength(2000);
  });
});
