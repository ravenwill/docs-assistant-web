import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { SafeMarkdownPipe } from '../../shared/safe-markdown.pipe';
import { CitationList, type HighlightRequest } from './citation-list.component';
import type { Turn } from './chat.store';
import { ErrorNotice } from './error-notice.component';
import { UsageBadge } from './usage-badge.component';

@Component({
  selector: 'da-turn',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SafeMarkdownPipe, CitationList, ErrorNotice, UsageBadge],
  template: `
    <article class="turn">
      <h2 class="turn__question"><span class="sr-only">Question: </span>{{ turn().question }}</h2>

      <div class="turn__body" [attr.aria-busy]="streaming()">
        @if (streaming() && !turn().answer) {
          <p class="loading" role="status">
            <span class="spinner" aria-hidden="true"></span>
            Searching the docs&hellip;
          </p>
        }

        @if (refused()) {
          <div class="notice notice--refusal" role="status">
            <p class="notice__title">Not covered by the docs</p>
            <p>{{ turn().answer }}</p>
            <p class="notice__hint">
              Try rephrasing your question, or ask about a specific feature.
            </p>
          </div>
        } @else if (turn().answer) {
          <div class="answer" [class.answer--incomplete]="incomplete()" aria-live="polite">
            @if (incomplete()) {
              <p class="answer__label">Incomplete answer</p>
            }
            <!-- Clicks on citation markers bubble up from real <a> elements, which are already
                 keyboard operable; this wrapper adds no interaction of its own. -->
            <div
              class="markdown"
              role="presentation"
              [innerHTML]="turn().answer | safeMarkdown: linkable()"
              (click)="onAnswerClick($event)"
            ></div>
          </div>
        }

        @if (truncated()) {
          <p class="note" role="status">Answer was cut off.</p>
        }

        @if (turn().error; as error) {
          <da-error-notice
            [error]="error"
            [cooldown]="cooldown()"
            [canRetry]="isLast()"
            (retry)="retry.emit()"
          />
        }

        @if (turn().status === 'stopped') {
          <p class="note" role="status">
            Stopped before the answer finished.
            @if (isLast()) {
              <button type="button" class="btn btn--link" (click)="retry.emit()">Ask again</button>
            }
          </p>
        }
      </div>

      @if (turn().status === 'done' || turn().status === 'streaming') {
        <da-citation-list
          [citations]="turn().citations"
          [retrieved]="showRetrieved() ? turn().retrieved : []"
          [retrievedLabel]="refused() ? 'Closest passages' : 'Retrieved passages'"
          [highlight]="highlight()"
          [idPrefix]="'turn-' + turn().id"
        />
      }

      @if (turn().usage; as usage) {
        <da-usage-badge [usage]="usage" />
      }
    </article>
  `,
})
export class TurnComponent {
  readonly turn = input.required<Turn>();
  readonly isLast = input(false);
  readonly cooldown = input(0);
  readonly retry = output();

  protected readonly highlight = signal<HighlightRequest | null>(null);
  private seq = 0;

  protected readonly streaming = computed(() => this.turn().status === 'streaming');
  protected readonly refused = computed(() => this.turn().done?.finishReason === 'refused');
  protected readonly truncated = computed(() => this.turn().done?.finishReason === 'truncated');
  /** Partial text from a failed or stopped request must never look like a finished answer. */
  protected readonly incomplete = computed(() => {
    const status = this.turn().status;
    return status === 'error' || status === 'stopped';
  });
  /** Markers become links only for citations whose `citation` event has arrived. */
  protected readonly linkable = computed(() => this.turn().citations.map((c) => c.index));
  protected readonly showRetrieved = computed(
    () => this.turn().status === 'done' && this.turn().retrieved.length > 0,
  );

  protected onAnswerClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const marker = target.closest('a.cite');
    if (marker === null) {
      return;
    }
    event.preventDefault();
    const index = Number(marker.getAttribute('data-cite'));
    if (Number.isInteger(index)) {
      this.highlight.set({ index, seq: ++this.seq });
    }
  }
}
