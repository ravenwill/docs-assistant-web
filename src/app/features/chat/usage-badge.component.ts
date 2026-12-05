import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { UsageEvent } from '../../core/api/contract';
import { formatCost, formatCount, formatDuration } from '../../shared/format';

@Component({
  selector: 'da-usage-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let u = usage();
    <p class="usage" aria-label="Usage for this answer">
      @if (u.model === 'none') {
        <span>No model call</span>
      } @else {
        <span>{{ u.model }}</span>
      }
      <span>{{ count(u.inputTokens) }} tokens in</span>
      <span>{{ count(u.outputTokens) }} out</span>
      <span>
        {{ cost(u.costUsd) }}
        @if (u.costUsd !== null && u.costEstimated) {
          <span class="usage__tag">estimated</span>
        }
      </span>
      <span>{{ duration(u.latencyMs) }}</span>
    </p>
  `,
})
export class UsageBadge {
  readonly usage = input.required<UsageEvent>();

  protected readonly cost = formatCost;
  protected readonly count = formatCount;
  protected readonly duration = formatDuration;
}
