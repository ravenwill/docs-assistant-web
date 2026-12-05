import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { environment } from '../../../environments/environment';
import { validateQuestion } from './question';

@Component({
  selector: 'da-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="composer" (submit)="onSubmit($event)" novalidate>
      <label class="composer__label" for="da-question">Ask about the NestJS documentation</label>
      <div class="composer__row">
        <textarea
          #field
          id="da-question"
          name="question"
          rows="2"
          autocomplete="off"
          placeholder="For example: How do I register a custom provider with useFactory?"
          [value]="text()"
          [disabled]="busy()"
          [attr.aria-invalid]="message() ? 'true' : null"
          [attr.aria-describedby]="
            message() ? 'da-question-help da-question-error' : 'da-question-help'
          "
          (input)="onInput($event)"
          (keydown.enter)="onEnter($event)"
        ></textarea>
        @if (busy()) {
          <button type="button" class="btn btn--secondary" (click)="stopped.emit()">Stop</button>
        } @else {
          <button type="submit" class="btn btn--primary" [disabled]="cooldown() > 0">
            {{ cooldown() > 0 ? 'Wait ' + cooldown() + ' s' : 'Ask' }}
          </button>
        }
      </div>
      <div class="composer__meta">
        <span id="da-question-help">Enter sends, Shift+Enter adds a new line.</span>
        <span [class.composer__count--over]="over()" class="composer__count">
          {{ length() }} / {{ max }}
        </span>
      </div>
      @if (message(); as text) {
        <p id="da-question-error" class="field-error" role="alert">{{ text }}</p>
      }
    </form>
  `,
})
export class Composer {
  readonly busy = input(false);
  readonly cooldown = input(0);
  readonly submitted = output<string>();
  readonly stopped = output();

  protected readonly max = environment.maxQuestionLength;
  protected readonly text = signal('');
  private readonly attempted = signal(false);
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  private wasBusy = false;

  protected readonly length = computed(() => this.text().trim().length);
  protected readonly over = computed(() => this.length() > this.max);
  /** Too-long is reported live; "required" only after the user tried to send (AC-1.4, AC-1.5). */
  protected readonly message = computed(() => {
    const problem = validateQuestion(this.text());
    return this.over() || this.attempted() ? problem : null;
  });

  constructor() {
    // Give the keyboard back to the question box when an answer finishes (AC-1.2).
    afterRenderEffect(() => {
      const busy = this.busy();
      if (this.wasBusy && !busy) {
        this.field()?.nativeElement.focus();
      }
      this.wasBusy = busy;
    });
  }

  protected onInput(event: Event): void {
    this.text.set((event.target as HTMLTextAreaElement).value);
  }

  protected onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.shiftKey || key.isComposing) {
      return;
    }
    key.preventDefault();
    this.submit();
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.submit();
  }

  private submit(): void {
    this.attempted.set(true);
    if (this.busy() || this.cooldown() > 0 || validateQuestion(this.text()) !== null) {
      return;
    }
    this.submitted.emit(this.text().trim());
    this.text.set('');
    this.attempted.set(false);
  }
}
