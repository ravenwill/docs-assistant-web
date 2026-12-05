import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, type ErrorInfo } from '../../core/api/api-error';
import { ApiClient } from '../../core/api/api.client';
import type { HealthResponse, SourcesResponse } from '../../core/api/contract';
import { describeError } from '../../core/error/error-mapper';
import { isHttpsUrl } from '../../shared/markdown';

type LoadState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly sources: SourcesResponse;
      readonly health: HealthResponse | null;
    }
  | { readonly kind: 'error'; readonly title: string; readonly message: string };

@Component({
  selector: 'da-sources-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="page">
      <h1>Sources and licence</h1>
      @switch (state().kind) {
        @case ('loading') {
          <p class="loading" role="status">
            <span class="spinner" aria-hidden="true"></span>
            Loading the corpus description&hellip;
          </p>
        }
        @case ('error') {
          @let failure = errorState();
          <div class="notice notice--error" role="alert">
            <p class="notice__title">{{ failure?.title }}</p>
            <p>{{ failure?.message }}</p>
            <button type="button" class="btn btn--secondary" (click)="load()">Retry</button>
          </div>
        }
        @case ('ready') {
          @let data = ready();
          @if (data) {
            <section aria-labelledby="corpus-title">
              <h2 id="corpus-title">{{ data.sources.corpus.title }}</h2>
              <p>{{ data.sources.corpus.attribution }}</p>
              <dl class="facts">
                <div>
                  <dt>Licence</dt>
                  <dd>
                    @if (safe(data.sources.corpus.licenseUrl)) {
                      <a
                        [href]="data.sources.corpus.licenseUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {{ data.sources.corpus.license }}
                      </a>
                    } @else {
                      {{ data.sources.corpus.license }}
                    }
                  </dd>
                </div>
                <div>
                  <dt>Upstream</dt>
                  <dd>
                    @if (safe(data.sources.corpus.upstreamUrl)) {
                      <a
                        [href]="data.sources.corpus.upstreamUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {{ data.sources.corpus.upstreamUrl }}
                      </a>
                    } @else {
                      {{ data.sources.corpus.upstreamUrl }}
                    }
                  </dd>
                </div>
                <div>
                  <dt>Snapshot commit</dt>
                  <dd>
                    <code>{{ data.sources.corpus.upstreamCommit }}</code>
                  </dd>
                </div>
                <div>
                  <dt>Built</dt>
                  <dd>{{ data.sources.corpus.builtAt }}</dd>
                </div>
                @if (data.health) {
                  <div>
                    <dt>Answer mode</dt>
                    <dd>
                      {{ data.health.llmMode === 'fake' ? 'Stub (canned answers)' : 'Live model' }}
                    </dd>
                  </div>
                }
              </dl>
            </section>
            <section aria-labelledby="pages-title">
              <h2 id="pages-title">Pages ({{ data.sources.sources.length }})</h2>
              <ul class="pages">
                @for (source of data.sources.sources; track source.id) {
                  <li>
                    @if (safe(source.url)) {
                      <a [href]="source.url" target="_blank" rel="noopener noreferrer">
                        {{ source.title }}
                        <span class="sr-only">(opens in a new tab)</span>
                      </a>
                    } @else {
                      {{ source.title }}
                    }
                    <span class="pages__meta">{{ source.chunkCount }} passages</span>
                  </li>
                }
              </ul>
            </section>
          }
        }
      }
      <p><a routerLink="/">Back to the assistant</a></p>
    </div>
  `,
})
export class SourcesPage {
  private readonly api = inject(ApiClient);
  protected readonly state = signal<LoadState>({ kind: 'loading' });

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.state.set({ kind: 'loading' });
    try {
      const sources = await this.api.sources();
      // Health is a bonus (answer mode); the page works without it.
      const health = await this.api.health().catch(() => null);
      this.state.set({ kind: 'ready', sources, health });
    } catch (error) {
      const info: ErrorInfo =
        error instanceof ApiError ? error.info : ApiError.client('unexpected_response').info;
      const view = describeError(info);
      this.state.set({ kind: 'error', title: view.title, message: view.message });
    }
  }

  protected ready(): { sources: SourcesResponse; health: HealthResponse | null } | null {
    const state = this.state();
    return state.kind === 'ready' ? state : null;
  }

  protected errorState(): { title: string; message: string } | null {
    const state = this.state();
    return state.kind === 'error' ? state : null;
  }

  protected safe(url: string): boolean {
    return isHttpsUrl(url);
  }
}
