import { TestBed } from '@angular/core/testing';
import { jsonResponse } from '../../../testing/http';
import { ApiError } from './api-error';
import { ApiClient } from './api.client';
import { API_BASE_URL, FETCH_FN } from './chat-stream.service';

const HEALTH = {
  status: 'ok',
  version: '0.1.0',
  uptimeSeconds: 12,
  model: 'claude-sonnet-5-5',
  llmMode: 'fake',
  corpus: { name: 'nestjs-docs', documents: 52, chunks: 614, builtAt: '2026-12-04T12:00:00.000Z' },
};

function client(fetchFn: typeof fetch): ApiClient {
  TestBed.configureTestingModule({
    providers: [
      { provide: FETCH_FN, useValue: fetchFn },
      { provide: API_BASE_URL, useValue: 'http://api.test' },
    ],
  });
  return TestBed.inject(ApiClient);
}

describe('ApiClient', () => {
  it('reads /api/health', async () => {
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(jsonResponse(JSON.stringify(HEALTH), 200)),
    );
    const health = await client(fetchFn).health();
    expect(health.llmMode).toBe('fake');
    expect(fetchFn.mock.calls[0]?.[0]).toBe('http://api.test/api/health');
  });

  it('accepts the degraded 503 health response, which has the normal shape', async () => {
    const degraded = JSON.stringify({ ...HEALTH, status: 'degraded' });
    const health = await client(() => Promise.resolve(jsonResponse(degraded, 503))).health();
    expect(health.status).toBe('degraded');
  });

  it('retries a GET once on a network error', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(JSON.stringify(HEALTH), 200));
    await expect(client(fetchFn).health()).resolves.toMatchObject({ status: 'ok' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('gives up with network_error after the retry fails too', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch')));
    const failure = await client(fetchFn)
      .health()
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).info.code).toBe('network_error');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('maps an error envelope to ApiError', async () => {
    const body = JSON.stringify({
      error: { code: 'rate_limited', message: 'slow', requestId: 'r', retryable: true },
    });
    const failure = await client(() => Promise.resolve(jsonResponse(body, 429)))
      .sources()
      .catch((e: unknown) => e);
    expect((failure as ApiError).info).toMatchObject({ code: 'rate_limited', status: 429 });
  });

  it('rejects a body that is neither the shape nor the envelope', async () => {
    const failure = await client(() => Promise.resolve(jsonResponse('{"hello":1}', 200)))
      .sources()
      .catch((e: unknown) => e);
    expect((failure as ApiError).info.code).toBe('unexpected_response');
  });
});
