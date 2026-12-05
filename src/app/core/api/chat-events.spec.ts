import { ContractError, parseChatEvent } from './chat-events';
import type { ChatEvent } from './contract';
import { FIXTURES } from '../../../testing/fixtures';
import { SseParser } from './sse-parser';

function eventsOf(fixture: string): ChatEvent[] {
  const parsed: ChatEvent[] = [];
  for (const message of new SseParser().push(fixture)) {
    const event = parseChatEvent(message);
    if (event) {
      parsed.push(event);
    }
  }
  return parsed;
}

describe('contract fixtures', () => {
  it('answer.sse follows the answer sequence: meta, delta+, citation*, usage, done', () => {
    const types = eventsOf(FIXTURES.answer).map((e) => e.type);
    expect(types).toEqual(['meta', 'delta', 'delta', 'delta', 'citation', 'usage', 'done']);
  });

  it('answer.sse carries the documented values', () => {
    const events = eventsOf(FIXTURES.answer);
    const meta = events[0];
    const citation = events.find((e) => e.type === 'citation');
    const done = events.at(-1);
    expect(meta?.type === 'meta' && meta.data.retrieval.sources).toHaveLength(2);
    expect(citation?.type === 'citation' && citation.data.index).toBe(1);
    expect(done?.type === 'done' && done.data.finishReason).toBe('answered');
    const text = events.flatMap((e) => (e.type === 'delta' ? [e.data.text] : [])).join('');
    expect(text).toBe(
      'Register it with `provide` and `useFactory`, and list dependencies in `inject` [1]. The factory can also be `async` [1].',
    );
  });

  it('refusal.sse has one delta, no citations, zero cost and a null first-token time', () => {
    const events = eventsOf(FIXTURES.refusal);
    expect(events.map((e) => e.type)).toEqual(['meta', 'delta', 'usage', 'done']);
    const usage = events.find((e) => e.type === 'usage');
    const done = events.at(-1);
    expect(usage?.type === 'usage' && usage.data.costUsd).toBe(0);
    expect(usage?.type === 'usage' && usage.data.timeToFirstTokenMs).toBeNull();
    expect(done?.type === 'done' && done.data.refusalReason).toBe('no_sources');
  });

  it('error.sse ends with a terminal error and no usage or done', () => {
    const events = eventsOf(FIXTURES.error);
    expect(events.map((e) => e.type)).toEqual(['meta', 'error']);
    const last = events.at(-1);
    expect(last?.type === 'error' && last.data.code).toBe('upstream_timeout');
    expect(last?.type === 'error' && last.data.retryable).toBe(true);
  });

  it('model_declined refusal and truncated answers parse', () => {
    const declined = eventsOf(FIXTURES.refusalDeclined).at(-1);
    expect(declined?.type === 'done' && declined.data.refusalReason).toBe('model_declined');
    const truncated = eventsOf(FIXTURES.truncated).at(-1);
    expect(truncated?.type === 'done' && truncated.data.finishReason).toBe('truncated');
  });

  it('accepts a null costUsd with a null pricingVersion', () => {
    const usage = eventsOf(FIXTURES.badMarker).find((e) => e.type === 'usage');
    expect(usage?.type === 'usage' && usage.data.costUsd).toBeNull();
    expect(usage?.type === 'usage' && usage.data.pricingVersion).toBeNull();
  });

  it('rate-limited.json is the error envelope', () => {
    const body = JSON.parse(FIXTURES.rateLimited) as {
      error: { code: string; retryable: boolean };
    };
    expect(body.error.code).toBe('rate_limited');
    expect(body.error.retryable).toBe(true);
  });
});

describe('parseChatEvent', () => {
  it('ignores unknown event names for forward compatibility', () => {
    expect(parseChatEvent({ event: 'telemetry', data: '{"x":1}' })).toBeNull();
  });

  it('ignores unknown fields on known events', () => {
    const event = parseChatEvent({ event: 'delta', data: '{"text":"a","future":true}' });
    expect(event).toEqual({ type: 'delta', data: { text: 'a' } });
  });

  it('throws ContractError on invalid JSON', () => {
    expect(() => parseChatEvent({ event: 'delta', data: '{nope' })).toThrow(ContractError);
  });

  it('throws ContractError when a required field has the wrong type', () => {
    expect(() => parseChatEvent({ event: 'delta', data: '{"text":5}' })).toThrow(ContractError);
    expect(() => parseChatEvent({ event: 'done', data: '{}' })).toThrow(ContractError);
  });

  it('rejects an unknown finishReason', () => {
    const data = JSON.stringify({
      requestId: 'r',
      finishReason: 'exploded',
      refusalReason: null,
      citedSourceIds: [],
    });
    expect(() => parseChatEvent({ event: 'done', data })).toThrow(ContractError);
  });
});
