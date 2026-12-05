import { TestBed } from '@angular/core/testing';
import { FIXTURES } from '../../../testing/fixtures';
import { chunked, jsonResponse, sseResponse } from '../../../testing/http';
import { ApiError } from './api-error';
import { API_BASE_URL, ChatStreamService, FETCH_FN } from './chat-stream.service';
import type { ChatEvent, ChatMessage } from './contract';

const QUESTION: readonly ChatMessage[] = [{ role: 'user', content: 'How do guards work?' }];

function setup(fetchFn: typeof fetch): ChatStreamService {
  TestBed.configureTestingModule({
    providers: [
      { provide: FETCH_FN, useValue: fetchFn },
      { provide: API_BASE_URL, useValue: 'http://api.test' },
    ],
  });
  return TestBed.inject(ChatStreamService);
}

async function collect(
  service: ChatStreamService,
  signal: AbortSignal = new AbortController().signal,
): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of service.stream(QUESTION, signal)) {
    events.push(event);
  }
  return events;
}

async function failureOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the promise to reject');
}

describe('ChatStreamService', () => {
  it('posts the messages as JSON and asks for an event stream', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(sseResponse([FIXTURES.answer])));
    await collect(setup(fetchFn));

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/api/chat');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    });
    expect(JSON.parse(init?.body as string)).toEqual({ messages: QUESTION });
  });

  it('streams the answer fixture in order, however the network chunks it', async () => {
    for (const size of [1, 7, 64, 100000]) {
      TestBed.resetTestingModule();
      const service = setup(() => Promise.resolve(sseResponse(chunked(FIXTURES.answer, size))));
      const types = (await collect(service)).map((e) => e.type);
      expect(types).toEqual(['meta', 'delta', 'delta', 'delta', 'citation', 'usage', 'done']);
    }
  });

  it('decodes multi-byte characters split across network chunks', async () => {
    const text =
      'event: delta\ndata: {"text":"café ✓"}\n\nevent: done\ndata: ' +
      '{"requestId":"r","finishReason":"answered","refusalReason":null,"citedSourceIds":[]}\n\n';
    const bytes = new TextEncoder().encode(text);
    const cut = text.indexOf('é') + 1; // splits the two-byte character
    const encoder = new TextEncoder();
    const prefixBytes = encoder.encode(text.slice(0, cut)).length - 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, prefixBytes));
        controller.enqueue(bytes.slice(prefixBytes));
        controller.close();
      },
    });
    const response = new Response(body, {
      headers: { 'Content-Type': 'text/event-stream' },
    });
    const events = await collect(setup(() => Promise.resolve(response)));
    expect(events[0]).toEqual({ type: 'delta', data: { text: 'café ✓' } });
  });

  it('ignores heartbeat comments and unknown events', async () => {
    const stream = ': keep-alive\n\nevent: telemetry\ndata: {}\n\n' + FIXTURES.refusal;
    const events = await collect(setup(() => Promise.resolve(sseResponse([stream]))));
    expect(events.map((e) => e.type)).toEqual(['meta', 'delta', 'usage', 'done']);
  });

  it('yields a terminal error event and stops', async () => {
    const events = await collect(setup(() => Promise.resolve(sseResponse([FIXTURES.error]))));
    expect(events.map((e) => e.type)).toEqual(['meta', 'error']);
  });

  it('stops reading after done, even if more data follows', async () => {
    const trailing = FIXTURES.refusal + 'event: delta\ndata: {"text":"late"}\n\n';
    const events = await collect(setup(() => Promise.resolve(sseResponse([trailing]))));
    expect(events.at(-1)?.type).toBe('done');
    expect(events.filter((e) => e.type === 'delta')).toHaveLength(1);
  });

  it('reports connection_lost when the stream ends without done or error', async () => {
    const partial = FIXTURES.answer.split('event: citation')[0] ?? '';
    const error = await failureOf(collect(setup(() => Promise.resolve(sseResponse([partial])))));
    expect(error.info.code).toBe('connection_lost');
    expect(error.info.retryable).toBe(true);
  });

  it('reports connection_lost when the connection breaks mid-stream', async () => {
    const service = setup(() =>
      Promise.resolve(sseResponse(chunked(FIXTURES.answer, 120), { failAfterChunks: 2 })),
    );
    const error = await failureOf(collect(service));
    expect(error.info.code).toBe('connection_lost');
  });

  it('reports network_error when fetch itself fails', async () => {
    const error = await failureOf(
      collect(setup(() => Promise.reject(new TypeError('Failed to fetch')))),
    );
    expect(error.info.code).toBe('network_error');
  });

  it('turns a 429 into rate_limited with the Retry-After seconds', async () => {
    const service = setup(() =>
      Promise.resolve(jsonResponse(FIXTURES.rateLimited, 429, { 'Retry-After': '37' })),
    );
    const error = await failureOf(collect(service));
    expect(error.info).toMatchObject({
      code: 'rate_limited',
      retryable: true,
      retryAfterSeconds: 37,
      status: 429,
      requestId: '0f4e8a7c-2b61-4c0e-9a3d-52b3c8d1f333',
    });
  });

  it('turns a 429 budget_exceeded into a non-retryable error', async () => {
    const service = setup(() =>
      Promise.resolve(jsonResponse(FIXTURES.budgetExceeded, 429, { 'Retry-After': '3600' })),
    );
    const error = await failureOf(collect(service));
    expect(error.info).toMatchObject({ code: 'budget_exceeded', retryable: false });
  });

  it('maps a JSON 400 response even if the content type says JSON', async () => {
    const body = JSON.stringify({
      error: { code: 'invalid_request', message: 'bad', requestId: 'r', retryable: false },
    });
    const error = await failureOf(collect(setup(() => Promise.resolve(jsonResponse(body, 400)))));
    expect(error.info.code).toBe('invalid_request');
  });

  it('handles a non-contract error page (for example from a proxy) without throwing raw', async () => {
    const html = new Response('<html>Bad gateway</html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });
    const error = await failureOf(collect(setup(() => Promise.resolve(html))));
    expect(error.info).toMatchObject({ code: 'unexpected_response', status: 502, retryable: true });
  });

  it('treats a 200 response that is not an event stream as an error', async () => {
    const error = await failureOf(
      collect(setup(() => Promise.resolve(jsonResponse('{"ok":true}', 200)))),
    );
    expect(error.info.code).toBe('unexpected_response');
  });

  it('rejects a malformed known event instead of rendering it', async () => {
    const bad = 'event: delta\ndata: {"text":42}\n\n';
    const error = await failureOf(collect(setup(() => Promise.resolve(sseResponse([bad])))));
    expect(error.info.code).toBe('unexpected_response');
  });

  it('ends quietly when the caller aborts', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn<typeof fetch>((_url, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    const pending = collect(setup(fetchFn), controller.signal);
    controller.abort();
    await expect(pending).resolves.toEqual([]);
  });
});
