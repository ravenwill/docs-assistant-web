import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'da-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <a class="skip-link" href="#main" (click)="focusMain($event)">Skip to content</a>
    <header class="site-header">
      <a class="brand" routerLink="/">Docs Assistant</a>
      <nav aria-label="Main">
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">
          Assistant
        </a>
        <a routerLink="/sources" routerLinkActive="active">Sources</a>
      </nav>
    </header>
    <main id="main" tabindex="-1">
      <router-outlet />
    </main>
    <footer class="site-footer">
      <p>
        Answers are generated from a subset of the NestJS documentation (MIT licence). This project
        is not affiliated with or endorsed by NestJS.
        <a routerLink="/sources">Sources and licence</a>
      </p>
    </footer>
  `,
})
export class App {
  protected focusMain(event: Event): void {
    event.preventDefault();
    const main = (event.target as HTMLElement).ownerDocument.getElementById('main');
    main?.focus();
  }
}
