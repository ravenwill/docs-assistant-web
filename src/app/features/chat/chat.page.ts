import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { ChatStore } from './chat.store';
import { Composer } from './composer.component';
import { TurnComponent } from './turn.component';

const EXAMPLE_QUESTIONS = [
  'How do I register a custom provider with useFactory?',
  'How do guards work?',
  'What is the capital of France?',
] as const;

@Component({
  selector: 'da-chat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Composer, TurnComponent],
  template: `
    <div class="chat">
      <div class="chat__toolbar">
        <h1 class="chat__heading">Ask the NestJS docs</h1>
        @if (store.turns().length > 0) {
          <button type="button" class="btn btn--secondary" (click)="store.newConversation()">
            New conversation
          </button>
        }
      </div>

      @if (store.turns().length === 0) {
        <section class="empty" aria-labelledby="empty-title">
          <h2 id="empty-title" class="empty__title">Grounded answers, with sources</h2>
          <p>
            Answers come only from a subset of the NestJS documentation and cite the passages they
            use. If the docs do not cover a question, the assistant says so instead of guessing.
          </p>
          <p class="empty__label" id="examples-label">Try an example</p>
          <ul class="empty__examples" aria-labelledby="examples-label">
            @for (example of examples; track example) {
              <li>
                <button
                  type="button"
                  class="btn btn--chip"
                  [disabled]="!store.canSend()"
                  (click)="ask(example)"
                >
                  {{ example }}
                </button>
              </li>
            }
          </ul>
        </section>
      }

      <div class="chat__log">
        @for (turn of store.turns(); track turn.id; let last = $last) {
          <da-turn
            [turn]="turn"
            [isLast]="last"
            [cooldown]="store.cooldown()"
            (retry)="store.retry()"
          />
        }
        <div #end></div>
      </div>

      <da-composer
        [busy]="store.busy()"
        [cooldown]="store.cooldown()"
        (submitted)="ask($event)"
        (stopped)="store.stop()"
      />
    </div>
  `,
})
export class ChatPage {
  protected readonly store = inject(ChatStore);
  protected readonly examples = EXAMPLE_QUESTIONS;
  private readonly end = viewChild<ElementRef<HTMLElement>>('end');
  private seenTurns = 0;

  constructor() {
    // Bring a new question and its answer into view; no forced scrolling while text streams.
    afterRenderEffect(() => {
      const count = this.store.turns().length;
      if (count > this.seenTurns) {
        const marker = this.end()?.nativeElement;
        if (marker && typeof marker.scrollIntoView === 'function') {
          marker.scrollIntoView({ block: 'end' });
        }
      }
      this.seenTurns = count;
    });
  }

  protected ask(question: string): void {
    void this.store.send(question);
  }
}
