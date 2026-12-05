import type { ApiErrorBody } from './contract';

/** Plain, serialisable description of a failure, stored in the chat state. */
export interface ErrorInfo {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly status: number | null;
}

export class ApiError extends Error {
  readonly info: ErrorInfo;

  constructor(info: ErrorInfo) {
    super(info.message);
    this.name = 'ApiError';
    this.info = info;
  }

  static fromBody(
    body: ApiErrorBody,
    extra: { status?: number | null; retryAfterSeconds?: number | null } = {},
  ): ApiError {
    return new ApiError({
      code: body.code,
      message: body.message,
      retryable: body.retryable,
      requestId: body.requestId,
      retryAfterSeconds: extra.retryAfterSeconds ?? null,
      status: extra.status ?? null,
    });
  }

  /** Errors that originate in the browser, never in the API. */
  static client(code: 'connection_lost' | 'network_error' | 'unexpected_response'): ApiError {
    const messages = {
      connection_lost: 'The connection was lost before the answer finished.',
      network_error: 'Could not reach the server.',
      unexpected_response: 'The server sent a response this app could not understand.',
    } as const;
    return new ApiError({
      code,
      message: messages[code],
      retryable: true,
      requestId: null,
      retryAfterSeconds: null,
      status: null,
    });
  }
}
