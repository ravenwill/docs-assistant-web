import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ErrorInfo } from '../../core/api/api-error';
import { describeError } from '../../core/error/error-mapper';

@Component({
  selector: 'da-error-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="notice notice--error" role="alert" [attr.data-kind]="view().kind">
      <p class="notice__title">{{ view().title }}</p>
      <p>{{ view().message }}</p>
      @if (view().retryable && canRetry()) {
        <button
          type="button"
          class="btn btn--secondary"
          [disabled]="cooldown() > 0"
          (click)="retry.emit()"
        >
          {{ cooldown() > 0 ? 'Retry in ' + cooldown() + ' s' : 'Retry' }}
        </button>
      }
      @if (error().requestId) {
        <p class="notice__ref">Reference: {{ error().requestId }}</p>
      }
    </div>
  `,
})
export class ErrorNotice {
  readonly error = input.required<ErrorInfo>();
  readonly cooldown = input(0);
  /** Only the newest turn can be retried; older failures stay as history. */
  readonly canRetry = input(true);
  readonly retry = output();

  protected readonly view = computed(() => describeError(this.error()));
}
