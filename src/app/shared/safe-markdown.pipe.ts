import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { renderMarkdown } from './markdown';

/**
 * The only place model output reaches `innerHTML`. `renderMarkdown` has already sanitised the
 * string with DOMPurify, so the bypass below never sees untrusted markup.
 */
@Pipe({ name: 'safeMarkdown' })
export class SafeMarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(text: string, linkableCitations: readonly number[] = []): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(text, linkableCitations));
  }
}
