/**
 * TypeScript mirror of API-CONTRACT.md (v1). The contract wins over this file: when they
 * disagree, fix this file and note the question in planning/CONTRACT-QUESTIONS.md.
 */

export type Role = 'user' | 'assistant';

export interface ChatMessage {
  readonly role: Role;
  readonly content: string;
}

export interface ChatRequest {
  readonly messages: readonly ChatMessage[];
}

export interface RetrievalSource {
  readonly index: number;
  readonly sourceId: string;
  readonly chunkId: string;
  readonly title: string;
  readonly heading: string;
  readonly url: string;
  readonly score: number;
}

export interface MetaEvent {
  readonly requestId: string;
  readonly model: string;
  readonly retrieval: {
    readonly query: string;
    readonly topK: number;
    readonly retrievalMs: number;
    readonly topScore: number;
    readonly minScore: number;
    readonly sources: readonly RetrievalSource[];
  };
}

export interface DeltaEvent {
  readonly text: string;
}

export interface CitationEvent {
  readonly index: number;
  readonly sourceId: string;
  readonly chunkId: string;
  readonly title: string;
  readonly heading: string;
  readonly url: string;
  readonly snippet: string;
}

export interface UsageEvent {
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly costUsd: number | null;
  readonly costEstimated: boolean;
  readonly pricingVersion: string | null;
  readonly latencyMs: number;
  readonly timeToFirstTokenMs: number | null;
}

export type FinishReason = 'answered' | 'refused' | 'truncated';
export type RefusalReason = 'no_sources' | 'model_declined' | null;

export interface DoneEvent {
  readonly requestId: string;
  readonly finishReason: FinishReason;
  readonly refusalReason: RefusalReason;
  readonly citedSourceIds: readonly string[];
}

/** Error codes defined by the contract (section 2) plus the client-side codes (section 6). */
export type KnownErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'method_not_allowed'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'budget_exceeded'
  | 'internal_error'
  | 'upstream_error'
  | 'upstream_overloaded'
  | 'upstream_timeout'
  | 'connection_lost'
  | 'network_error'
  | 'unexpected_response';

export interface ApiErrorBody {
  /** Unknown codes must be tolerated (section 9), so this stays a plain string. */
  readonly code: string;
  readonly message: string;
  readonly requestId: string;
  readonly retryable: boolean;
  readonly details?: readonly { readonly path: string; readonly issue: string }[];
}

export interface ErrorEventPayload {
  readonly error: ApiErrorBody;
}

export type ChatEvent =
  | { readonly type: 'meta'; readonly data: MetaEvent }
  | { readonly type: 'delta'; readonly data: DeltaEvent }
  | { readonly type: 'citation'; readonly data: CitationEvent }
  | { readonly type: 'usage'; readonly data: UsageEvent }
  | { readonly type: 'done'; readonly data: DoneEvent }
  | { readonly type: 'error'; readonly data: ApiErrorBody };

export interface HealthResponse {
  readonly status: string;
  readonly version: string;
  readonly uptimeSeconds: number;
  readonly model: string;
  readonly llmMode: string;
  readonly corpus: {
    readonly name: string;
    readonly documents: number;
    readonly chunks: number;
    readonly builtAt: string;
  };
}

export interface SourcesResponse {
  readonly corpus: {
    readonly name: string;
    readonly title: string;
    readonly license: string;
    readonly licenseUrl: string;
    readonly attribution: string;
    readonly upstreamUrl: string;
    readonly upstreamCommit: string;
    readonly builtAt: string;
  };
  readonly sources: readonly {
    readonly id: string;
    readonly title: string;
    readonly url: string;
    readonly chunkCount: number;
  }[];
}
