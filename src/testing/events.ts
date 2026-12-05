import { parseChatEvent } from '../app/core/api/chat-events';
import type { ChatEvent } from '../app/core/api/contract';
import { SseParser } from '../app/core/api/sse-parser';

/** Parses an SSE fixture into typed events, exactly as the real client does. */
export function eventsFrom(fixture: string): ChatEvent[] {
  const events: ChatEvent[] = [];
  for (const message of new SseParser().push(fixture)) {
    const event = parseChatEvent(message);
    if (event) {
      events.push(event);
    }
  }
  return events;
}

/** An async stream of the given events, as `ChatStreamService.stream` would produce. */
export async function* fromEvents(
  events: readonly ChatEvent[],
  failure?: Error,
): AsyncGenerator<ChatEvent, void, undefined> {
  for (const event of events) {
    await Promise.resolve();
    yield event;
  }
  if (failure !== undefined) {
    throw failure;
  }
}
