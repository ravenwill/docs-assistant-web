import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  signal,
  viewChildren,
} from '@angular/core';
import type { CitationEvent, RetrievalSource } from '../../core/api/contract';
import { isHttpsUrl } from '../../shared/markdown';

/** Asks the list to open and focus one source. `seq` makes repeated clicks on one marker count. */
export interface HighlightRequest {
  readonly index: number;
  readonly seq: number;
}

@Component({
  selector: 'da-citation-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (citations().length > 0) {
      <section class="sources" aria-labelledby="{{ idPrefix() }}-title">
        <h3 class="sources__title" id="{{ idPrefix() }}-title">Sources</h3>
        <ol class="sources__list">
          @for (citation of citations(); track citation.index) {
            <li class="source" [class.source--highlight]="highlighted() === citation.index">
              <div class="source__head">
                <span class="source__num" aria-hidden="true">[{{ citation.index }}]</span>
                <div class="source__title">
                  @if (safeUrl(citation.url)) {
                    <a [href]="citation.url" target="_blank" rel="noopener noreferrer">
                      {{ citation.title }}
                      <span class="sr-only">(source {{ citation.index }}, opens in a new tab)</span>
                    </a>
                  } @else {
                    <span
                      >{{ citation.title }}
                      <span class="sr-only">(source {{ citation.index }})</span></span
                    >
                  }
                  <span class="source__heading">{{ citation.heading }}</span>
                </div>
                <button
                  #toggle
                  type="button"
                  class="btn btn--link"
                  [attr.aria-expanded]="isOpen(citation.index)"
                  [attr.aria-controls]="idPrefix() + '-excerpt-' + citation.index"
                  (click)="toggleExcerpt(citation.index)"
                >
                  {{ isOpen(citation.index) ? 'Hide excerpt' : 'Show excerpt' }}
                  <span class="sr-only">for source {{ citation.index }}</span>
                </button>
              </div>
              @if (isOpen(citation.index)) {
                <blockquote
                  class="source__excerpt"
                  [id]="idPrefix() + '-excerpt-' + citation.index"
                >
                  {{ citation.snippet }}
                </blockquote>
              }
            </li>
          }
        </ol>
      </section>
    }
    @if (retrieved().length > 0) {
      <details class="retrieved">
        <summary>{{ retrievedLabel() }} ({{ retrieved().length }})</summary>
        <ol class="retrieved__list">
          @for (source of retrieved(); track source.chunkId) {
            <li>
              @if (safeUrl(source.url)) {
                <a [href]="source.url" target="_blank" rel="noopener noreferrer">
                  {{ source.heading }}
                  <span class="sr-only">(opens in a new tab)</span>
                </a>
              } @else {
                {{ source.heading }}
              }
              <span class="retrieved__score">score {{ source.score }}</span>
            </li>
          }
        </ol>
      </details>
    }
  `,
})
export class CitationList {
  readonly citations = input<readonly CitationEvent[]>([]);
  readonly retrieved = input<readonly RetrievalSource[]>([]);
  readonly highlight = input<HighlightRequest | null>(null);
  readonly idPrefix = input('sources');
  readonly retrievedLabel = input('Retrieved passages');

  protected readonly open = signal<ReadonlySet<number>>(new Set());
  protected readonly highlighted = computed(() => this.highlight()?.index ?? null);
  private readonly toggles = viewChildren<ElementRef<HTMLButtonElement>>('toggle');

  constructor() {
    afterRenderEffect(() => {
      const request = this.highlight();
      if (request === null) {
        return;
      }
      const position = this.citations().findIndex((c) => c.index === request.index);
      if (position === -1) {
        return;
      }
      this.open.update((current) => new Set(current).add(request.index));
      this.toggles()[position]?.nativeElement.focus();
    });
  }

  protected safeUrl(url: string): boolean {
    return isHttpsUrl(url);
  }

  protected isOpen(index: number): boolean {
    return this.open().has(index);
  }

  protected toggleExcerpt(index: number): void {
    this.open.update((current) => {
      const next = new Set(current);
      if (!next.delete(index)) {
        next.add(index);
      }
      return next;
    });
  }
}
