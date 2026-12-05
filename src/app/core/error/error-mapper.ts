import type { ErrorInfo } from '../api/api-error';
import { formatWait } from '../../shared/format';

export type ErrorKind = 'rate_limit' | 'budget' | 'upstream' | 'network' | 'request' | 'unknown';

export interface ErrorView {
  readonly kind: ErrorKind;
  readonly title: string;
  readonly message: string;
  readonly retryable: boolean;
}

/**
 * Maps an API or client error to copy the user can act on. Server `message` values are safe to
 * display (contract section 2) and are used where they add information.
 */
export function describeError(error: ErrorInfo): ErrorView {
  switch (error.code) {
    case 'rate_limited': {
      const wait = error.retryAfterSeconds;
      return {
        kind: 'rate_limit',
        title: 'Slow down a little',
        message:
          wait === null
            ? 'You are sending questions too quickly. Please wait a moment and try again.'
            : `You are sending questions too quickly. You can ask again in ${formatWait(wait)}.`,
        retryable: true,
      };
    }
    case 'budget_exceeded': {
      const wait = error.retryAfterSeconds;
      return {
        kind: 'budget',
        title: 'Temporarily unavailable',
        message:
          wait === null
            ? 'The daily usage limit for this demo has been reached. Please try again tomorrow.'
            : `The daily usage limit for this demo has been reached. It resets in about ${formatWait(wait)}.`,
        retryable: false,
      };
    }
    case 'upstream_timeout':
      return {
        kind: 'upstream',
        title: 'The model took too long',
        message: 'The model took too long to respond. Please try again.',
        retryable: true,
      };
    case 'upstream_overloaded':
      return {
        kind: 'upstream',
        title: 'The model is busy',
        message: 'The model is overloaded right now. Please try again in a moment.',
        retryable: true,
      };
    case 'upstream_error':
      return {
        kind: 'upstream',
        title: 'The model service failed',
        message: 'The model service had a problem. Please try again.',
        retryable: true,
      };
    case 'connection_lost':
      return {
        kind: 'network',
        title: 'Connection lost',
        message: 'The connection was lost before the answer finished. The answer is incomplete.',
        retryable: true,
      };
    case 'network_error':
      return {
        kind: 'network',
        title: 'Cannot reach the server',
        message: 'Check your connection and that the API is running, then try again.',
        retryable: true,
      };
    case 'invalid_request':
    case 'payload_too_large':
    case 'unsupported_media_type':
      return {
        kind: 'request',
        title: 'The question was not accepted',
        message: error.message,
        retryable: false,
      };
    case 'internal_error':
      return {
        kind: 'unknown',
        title: 'Something went wrong',
        message: 'The server hit an unexpected problem. Please try again.',
        retryable: true,
      };
    default:
      return {
        kind: 'unknown',
        title: 'Something went wrong',
        message: error.message || 'An unexpected error occurred.',
        retryable: error.retryable,
      };
  }
}
