import { Injectable, inject } from '@angular/core';
import { ApiError } from './api-error';
import { parseErrorBody } from './chat-events';
import { API_BASE_URL, FETCH_FN } from './chat-stream.service';
import type { HealthResponse, SourcesResponse } from './contract';

/** Typed client for the plain JSON endpoints. Chat streaming lives in `ChatStreamService`. */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly fetchFn = inject(FETCH_FN);
  private readonly baseUrl = inject(API_BASE_URL);

  health(): Promise<HealthResponse> {
    return this.get<HealthResponse>('/api/health', isHealth);
  }

  sources(): Promise<SourcesResponse> {
    return this.get<SourcesResponse>('/api/sources', isSources);
  }

  /** GET with a single automatic retry on network errors (ARCHITECTURE section 9). */
  private async get<T>(path: string, guard: (value: unknown) => value is T): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        headers: { Accept: 'application/json' },
      });
    } catch {
      try {
        response = await this.fetchFn(`${this.baseUrl}${path}`, {
          headers: { Accept: 'application/json' },
        });
      } catch {
        throw ApiError.client('network_error');
      }
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw ApiError.client('unexpected_response');
    }

    // A degraded /api/health answers 503 with the normal health shape.
    if (guard(body)) {
      return body;
    }
    if (typeof body === 'object' && body !== null && 'error' in body) {
      throw ApiError.fromBody(parseErrorBody(body.error), {
        status: response.status,
      });
    }
    throw ApiError.client('unexpected_response');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHealth(value: unknown): value is HealthResponse {
  return isRecord(value) && typeof value['status'] === 'string' && isRecord(value['corpus']);
}

function isSources(value: unknown): value is SourcesResponse {
  return isRecord(value) && isRecord(value['corpus']) && Array.isArray(value['sources']);
}
