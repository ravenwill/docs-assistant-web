import type { ErrorInfo } from '../api/api-error';
import { describeError } from './error-mapper';

function info(code: string, extra: Partial<ErrorInfo> = {}): ErrorInfo {
  return {
    code,
    message: 'server message',
    retryable: false,
    requestId: null,
    retryAfterSeconds: null,
    status: null,
    ...extra,
  };
}

describe('describeError', () => {
  it('explains a rate limit with the wait time and allows retry', () => {
    const view = describeError(info('rate_limited', { retryAfterSeconds: 37 }));
    expect(view).toMatchObject({ kind: 'rate_limit', retryable: true });
    expect(view.message).toContain('37 seconds');
  });

  it('copes with a rate limit without Retry-After', () => {
    expect(describeError(info('rate_limited')).message).toContain('wait a moment');
  });

  it('reports the daily budget as temporarily unavailable, not retryable', () => {
    const view = describeError(info('budget_exceeded', { retryAfterSeconds: 7200 }));
    expect(view).toMatchObject({
      kind: 'budget',
      title: 'Temporarily unavailable',
      retryable: false,
    });
    expect(view.message).toContain('2 hours');
  });

  it.each(['upstream_timeout', 'upstream_overloaded', 'upstream_error'])(
    'treats %s as a retryable upstream problem',
    (code) => {
      expect(describeError(info(code))).toMatchObject({ kind: 'upstream', retryable: true });
    },
  );

  it.each(['connection_lost', 'network_error'])(
    'treats %s as a retryable network problem',
    (code) => {
      expect(describeError(info(code))).toMatchObject({ kind: 'network', retryable: true });
    },
  );

  it('shows the safe server message for rejected requests', () => {
    const view = describeError(
      info('invalid_request', { message: 'messages[0].content too long' }),
    );
    expect(view.message).toBe('messages[0].content too long');
    expect(view.retryable).toBe(false);
  });

  it('never invents behaviour for unknown codes: uses the server message and retryable flag', () => {
    const view = describeError(info('brand_new_code', { message: 'Try later', retryable: true }));
    expect(view).toMatchObject({ kind: 'unknown', message: 'Try later', retryable: true });
  });
});
