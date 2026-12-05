import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { ApiError, type ErrorInfo } from '../../core/api/api-error';
import { ChatStreamService } from '../../core/api/chat-stream.service';
import type {
  ChatEvent,
  ChatMessage,
  CitationEvent,
  DoneEvent,
  RetrievalSource,
  UsageEvent,
} from '../../core/api/contract';
import { MAX_API_MESSAGES, MAX_API_MESSAGE_CHARS, validateQuestion } from './question';

export type TurnStatus = 'streaming' | 'done' | 'error' | 'stopped';

export interface Turn {
  readonly id: number;
  readonly question: string;
  /** Concatenated `delta` text. For `error` and `stopped` turns this is an incomplete answer. */
  readonly answer: string;
  readonly model: string | null;
  /** Passages retrieved for this question (`meta` event), cited or not. */
  readonly retrieved: readonly RetrievalSource[];
  /** Only sources that arrived in a `citation` event; markers link to these and nothing else. */
  readonly citations: readonly CitationEvent[];
  readonly usage: UsageEvent | null;
  readonly done: DoneEvent | null;
  readonly status: TurnStatus;
  readonly error: ErrorInfo | null;
}

/** History sent to the API: finished turns only, newest 10 messages, content capped at 2000. */
export function buildMessages(turns: readonly Turn[], question: string): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const turn of turns) {
    const answer = turn.answer.trim();
    if (turn.status === 'done' && answer.length > 0) {
      messages.push({ role: 'user', content: turn.question });
      messages.push({ role: 'assistant', content: answer.slice(0, MAX_API_MESSAGE_CHARS) });
    }
  }
  messages.push({ role: 'user', content: question });
  return messages.slice(-MAX_API_MESSAGES);
}

const DEFAULT_COOLDOWN_SECONDS = 30;

@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly streamService = inject(ChatStreamService);
  private readonly turnsState = signal<readonly Turn[]>([]);
  private readonly cooldownState = signal(0);
  private controller: AbortController | null = null;
  private nextId = 1;
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly turns = this.turnsState.asReadonly();
  /** Seconds left before the API's rate limit allows another question. */
  readonly cooldown = this.cooldownState.asReadonly();
  readonly busy = computed(() => this.turnsState().some((turn) => turn.status === 'streaming'));
  readonly canSend = computed(() => !this.busy() && this.cooldownState() === 0);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.controller?.abort();
      this.clearTimer();
    });
  }

  /** Returns `false` when the question was not sent (invalid, busy, or rate-limited). */
  async send(raw: string): Promise<boolean> {
    const question = raw.trim();
    if (validateQuestion(question) !== null || !this.canSend()) {
      return false;
    }

    const id = this.nextId++;
    const messages = buildMessages(this.turnsState(), question);
    this.turnsState.update((turns) => [
      ...turns,
      {
        id,
        question,
        answer: '',
        model: null,
        retrieved: [],
        citations: [],
        usage: null,
        done: null,
        status: 'streaming',
        error: null,
      },
    ]);

    const controller = new AbortController();
    this.controller = controller;
    try {
      for await (const event of this.streamService.stream(messages, controller.signal)) {
        this.apply(id, event);
      }
    } catch (error) {
      this.fail(id, error);
    } finally {
      if (this.controller === controller) {
        this.controller = null;
      }
      // Ended without `done` or `error`: only an abort ("Stop") can get here.
      this.patch(id, (turn) =>
        turn.status === 'streaming' ? { ...turn, status: 'stopped' } : turn,
      );
    }
    return true;
  }

  /** Re-asks the question of the last failed or stopped turn. */
  async retry(): Promise<boolean> {
    const last = this.turnsState().at(-1);
    if (!last || (last.status !== 'error' && last.status !== 'stopped') || !this.canSend()) {
      return false;
    }
    this.turnsState.update((turns) => turns.filter((turn) => turn.id !== last.id));
    return this.send(last.question);
  }

  stop(): void {
    this.controller?.abort();
  }

  /** Clears the conversation. The rate-limit cooldown stays: it belongs to the client IP. */
  newConversation(): void {
    this.controller?.abort();
    this.controller = null;
    this.turnsState.set([]);
  }

  private apply(id: number, event: ChatEvent): void {
    switch (event.type) {
      case 'meta':
        this.patch(id, (turn) => ({
          ...turn,
          model: event.data.model,
          retrieved: event.data.retrieval.sources,
        }));
        break;
      case 'delta':
        this.patch(id, (turn) => ({ ...turn, answer: turn.answer + event.data.text }));
        break;
      case 'citation':
        this.patch(id, (turn) => ({
          ...turn,
          citations: [...turn.citations.filter((c) => c.index !== event.data.index), event.data],
        }));
        break;
      case 'usage':
        this.patch(id, (turn) => ({ ...turn, usage: event.data }));
        break;
      case 'done':
        this.patch(id, (turn) => ({ ...turn, done: event.data, status: 'done' }));
        break;
      case 'error':
        this.setError(id, ApiError.fromBody(event.data).info);
        break;
    }
  }

  private fail(id: number, error: unknown): void {
    const info =
      error instanceof ApiError ? error.info : ApiError.client('unexpected_response').info;
    this.setError(id, info);
  }

  private setError(id: number, info: ErrorInfo): void {
    this.patch(id, (turn) => ({ ...turn, status: 'error', error: info }));
    if (info.code === 'rate_limited') {
      this.startCooldown(info.retryAfterSeconds ?? DEFAULT_COOLDOWN_SECONDS);
    }
  }

  private patch(id: number, change: (turn: Turn) => Turn): void {
    this.turnsState.update((turns) => turns.map((turn) => (turn.id === id ? change(turn) : turn)));
  }

  private startCooldown(seconds: number): void {
    this.clearTimer();
    this.cooldownState.set(Math.max(0, Math.ceil(seconds)));
    if (this.cooldownState() === 0) {
      return;
    }
    this.timer = setInterval(() => {
      this.cooldownState.update((value) => Math.max(0, value - 1));
      if (this.cooldownState() === 0) {
        this.clearTimer();
      }
    }, 1000);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
