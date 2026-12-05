import type {
  ApiErrorBody,
  ChatEvent,
  CitationEvent,
  DoneEvent,
  FinishReason,
  MetaEvent,
  RefusalReason,
  RetrievalSource,
  UsageEvent,
} from './contract';
import type { SseMessage } from './sse-parser';

export class ContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContractError';
  }
}

type Obj = Readonly<Record<string, unknown>>;

function obj(value: unknown, where: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ContractError(`${where}: expected an object`);
  }
  return value as Obj;
}

function str(o: Obj, key: string, where: string): string {
  const value = o[key];
  if (typeof value !== 'string') {
    throw new ContractError(`${where}.${key}: expected a string`);
  }
  return value;
}

function num(o: Obj, key: string, where: string): number {
  const value = o[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ContractError(`${where}.${key}: expected a number`);
  }
  return value;
}

function numOrNull(o: Obj, key: string, where: string): number | null {
  return o[key] === null ? null : num(o, key, where);
}

function bool(o: Obj, key: string, where: string): boolean {
  const value = o[key];
  if (typeof value !== 'boolean') {
    throw new ContractError(`${where}.${key}: expected a boolean`);
  }
  return value;
}

function arr(o: Obj, key: string, where: string): readonly unknown[] {
  const value = o[key];
  if (!Array.isArray(value)) {
    throw new ContractError(`${where}.${key}: expected an array`);
  }
  return value as readonly unknown[];
}

function parseRetrievalSource(value: unknown): RetrievalSource {
  const o = obj(value, 'source');
  return {
    index: num(o, 'index', 'source'),
    sourceId: str(o, 'sourceId', 'source'),
    chunkId: str(o, 'chunkId', 'source'),
    title: str(o, 'title', 'source'),
    heading: str(o, 'heading', 'source'),
    url: str(o, 'url', 'source'),
    score: num(o, 'score', 'source'),
  };
}

function parseMeta(value: unknown): MetaEvent {
  const o = obj(value, 'meta');
  const r = obj(o['retrieval'], 'meta.retrieval');
  return {
    requestId: str(o, 'requestId', 'meta'),
    model: str(o, 'model', 'meta'),
    retrieval: {
      query: str(r, 'query', 'meta.retrieval'),
      topK: num(r, 'topK', 'meta.retrieval'),
      retrievalMs: num(r, 'retrievalMs', 'meta.retrieval'),
      topScore: num(r, 'topScore', 'meta.retrieval'),
      minScore: num(r, 'minScore', 'meta.retrieval'),
      sources: arr(r, 'sources', 'meta.retrieval').map(parseRetrievalSource),
    },
  };
}

function parseCitation(value: unknown): CitationEvent {
  const o = obj(value, 'citation');
  return {
    index: num(o, 'index', 'citation'),
    sourceId: str(o, 'sourceId', 'citation'),
    chunkId: str(o, 'chunkId', 'citation'),
    title: str(o, 'title', 'citation'),
    heading: str(o, 'heading', 'citation'),
    url: str(o, 'url', 'citation'),
    snippet: str(o, 'snippet', 'citation'),
  };
}

function parseUsage(value: unknown): UsageEvent {
  const o = obj(value, 'usage');
  return {
    model: str(o, 'model', 'usage'),
    inputTokens: num(o, 'inputTokens', 'usage'),
    outputTokens: num(o, 'outputTokens', 'usage'),
    cacheReadTokens: num(o, 'cacheReadTokens', 'usage'),
    cacheCreationTokens: num(o, 'cacheCreationTokens', 'usage'),
    costUsd: numOrNull(o, 'costUsd', 'usage'),
    costEstimated: bool(o, 'costEstimated', 'usage'),
    pricingVersion: o['pricingVersion'] === null ? null : str(o, 'pricingVersion', 'usage'),
    latencyMs: num(o, 'latencyMs', 'usage'),
    timeToFirstTokenMs: numOrNull(o, 'timeToFirstTokenMs', 'usage'),
  };
}

const FINISH_REASONS: readonly FinishReason[] = ['answered', 'refused', 'truncated'];
const REFUSAL_REASONS: readonly RefusalReason[] = ['no_sources', 'model_declined', null];

function parseDone(value: unknown): DoneEvent {
  const o = obj(value, 'done');
  const finishReason = str(o, 'finishReason', 'done');
  const refusalReason = o['refusalReason'] === null ? null : str(o, 'refusalReason', 'done');
  if (!FINISH_REASONS.includes(finishReason as FinishReason)) {
    throw new ContractError(`done.finishReason: unknown value "${finishReason}"`);
  }
  if (!REFUSAL_REASONS.includes(refusalReason as RefusalReason)) {
    throw new ContractError(`done.refusalReason: unknown value "${String(refusalReason)}"`);
  }
  return {
    requestId: str(o, 'requestId', 'done'),
    finishReason: finishReason as FinishReason,
    refusalReason: refusalReason as RefusalReason,
    citedSourceIds: arr(o, 'citedSourceIds', 'done').map((id) => {
      if (typeof id !== 'string') {
        throw new ContractError('done.citedSourceIds: expected strings');
      }
      return id;
    }),
  };
}

export function parseErrorBody(value: unknown): ApiErrorBody {
  const o = obj(value, 'error');
  return {
    code: str(o, 'code', 'error'),
    message: str(o, 'message', 'error'),
    requestId: typeof o['requestId'] === 'string' ? o['requestId'] : '',
    retryable: bool(o, 'retryable', 'error'),
  };
}

/**
 * Converts a raw SSE message to a typed chat event. Unknown event names return `null` so that
 * additive contract changes do not break old clients (contract section 9). Malformed payloads of
 * known events throw `ContractError`.
 */
export function parseChatEvent(message: SseMessage): ChatEvent | null {
  switch (message.event) {
    case 'meta':
    case 'delta':
    case 'citation':
    case 'usage':
    case 'done':
    case 'error':
      break;
    default:
      return null;
  }

  let json: unknown;
  try {
    json = JSON.parse(message.data);
  } catch {
    throw new ContractError(`${message.event}: payload is not valid JSON`);
  }

  switch (message.event) {
    case 'meta':
      return { type: 'meta', data: parseMeta(json) };
    case 'delta':
      return { type: 'delta', data: { text: str(obj(json, 'delta'), 'text', 'delta') } };
    case 'citation':
      return { type: 'citation', data: parseCitation(json) };
    case 'usage':
      return { type: 'usage', data: parseUsage(json) };
    case 'done':
      return { type: 'done', data: parseDone(json) };
    default:
      return { type: 'error', data: parseErrorBody(obj(json, 'error')['error']) };
  }
}
