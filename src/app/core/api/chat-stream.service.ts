import { Injectable, InjectionToken, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ApiError } from './api-error';
import { ContractError, parseChatEvent, parseErrorBody } from './chat-events';
import type { ChatEvent, ChatMessage } from './contract';
import { SseParser } from './sse-parser';

/** Indirection over `fetch` so tests can supply a fake without touching globals. */
export const FETCH_FN = new InjectionToken<typeof fetch>('FETCH_FN', {
  providedIn: 'root',
  factory: () => (input, init) => globalThis.fetch(input, init),
});

export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl,
});

function parseRetryAfter(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * Streams `POST /api/chat` with `fetch` and a `ReadableStream` reader (not `EventSource`, which
 * cannot POST). Yields typed events until `done` or `error`. Throws `ApiError` for failures that
 * happen before the stream starts or when the connection drops without a terminal event.
 * Aborting the signal ends the generator quietly; callers check `signal.aborted`.
 */
@Injectable({ providedIn: 'root' })
export class ChatStreamService {
  private readonly fetchFn = inject(FETCH_FN);
  private readonly baseUrl = inject(API_BASE_URL);

  async *stream(
    messages: readonly ChatMessage[],
    signal: AbortSignal,
  ): AsyncGenerator<ChatEvent, void, undefined> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ messages }),
        signal,
      });
    } catch {
      if (signal.aborted) {
        return;
      }
      throw ApiError.client('network_error');
    }

    const contentType = response.headers.get('Content-Type') ?? '';
    if (!response.ok || !contentType.includes('text/event-stream')) {
      throw await this.toApiError(response);
    }
    if (response.body === null) {
      throw ApiError.client('connection_lost');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser();
    try {
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch {
          if (signal.aborted) {
            return;
          }
          throw ApiError.client('connection_lost');
        }
        if (chunk.done) {
          break;
        }
        for (const message of parser.push(decoder.decode(chunk.value, { stream: true }))) {
          let event: ChatEvent | null;
          try {
            event = parseChatEvent(message);
          } catch (error) {
            if (error instanceof ContractError) {
              throw ApiError.client('unexpected_response');
            }
            throw error;
          }
          if (event === null) {
            continue;
          }
          yield event;
          if (event.type === 'done' || event.type === 'error') {
            return;
          }
        }
      }
      if (signal.aborted) {
        return;
      }
      // The contract requires `done` or `error` last; anything else means the connection dropped.
      throw ApiError.client('connection_lost');
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }

  private async toApiError(response: Response): Promise<ApiError> {
    const status = response.status;
    const retryAfterSeconds = parseRetryAfter(response.headers.get('Retry-After'));
    try {
      const body: unknown = await response.json();
      if (typeof body === 'object' && body !== null && 'error' in body) {
        return ApiError.fromBody(parseErrorBody(body.error), {
          status,
          retryAfterSeconds,
        });
      }
    } catch {
      // Not the contract envelope (for example a proxy error page): fall through.
    }
    return new ApiError({
      code: 'unexpected_response',
      message: 'The server sent a response this app could not understand.',
      retryable: status >= 500,
      requestId: response.headers.get('X-Request-Id'),
      retryAfterSeconds,
      status,
    });
  }
}
