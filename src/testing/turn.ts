import type { Turn } from '../app/features/chat/chat.store';
import { eventsFrom } from './events';

/** Folds a fixture into a finished `Turn`, the same way the store does event by event. */
export function turnFromFixture(fixture: string, overrides: Partial<Turn> = {}): Turn {
  let turn: Turn = {
    id: 1,
    question: 'How do I register a custom provider with useFactory?',
    answer: '',
    model: null,
    retrieved: [],
    citations: [],
    usage: null,
    done: null,
    status: 'streaming',
    error: null,
  };
  for (const event of eventsFrom(fixture)) {
    switch (event.type) {
      case 'meta':
        turn = { ...turn, model: event.data.model, retrieved: event.data.retrieval.sources };
        break;
      case 'delta':
        turn = { ...turn, answer: turn.answer + event.data.text };
        break;
      case 'citation':
        turn = { ...turn, citations: [...turn.citations, event.data] };
        break;
      case 'usage':
        turn = { ...turn, usage: event.data };
        break;
      case 'done':
        turn = { ...turn, done: event.data, status: 'done' };
        break;
      case 'error':
        turn = {
          ...turn,
          status: 'error',
          error: {
            code: event.data.code,
            message: event.data.message,
            retryable: event.data.retryable,
            requestId: event.data.requestId,
            retryAfterSeconds: null,
            status: null,
          },
        };
        break;
    }
  }
  return { ...turn, ...overrides };
}
