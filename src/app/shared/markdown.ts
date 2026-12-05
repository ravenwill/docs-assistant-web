import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const markdown = new Marked({ gfm: true, breaks: false });

const ALLOWED_TAGS = [
  'p',
  'br',
  'hr',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
];

/** Only absolute https links survive: no http, javascript:, data:, mailto: or relative URLs. */
const HTTPS_ONLY = /^https:\/\/[^\s]+$/i;

export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Renders model output (untrusted Markdown) to a sanitised HTML string.
 *
 * 1. `marked` parses Markdown; raw HTML in the answer is parsed too, so step 2 is mandatory.
 * 2. DOMPurify keeps an allow-list of tags, only `href` and `title` attributes, https-only links.
 * 3. Citation markers `[n]` become links only when `n` is in `linkableCitations` (a `citation`
 *    event arrived); otherwise they stay plain text. Code blocks and existing links are skipped.
 * 4. External links open in a new tab with `rel="noopener noreferrer"`.
 */
export function renderMarkdown(text: string, linkableCitations: readonly number[] = []): string {
  const html = markdown.parse(text, { async: false });
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'title'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: HTTPS_ONLY,
  });

  const doc = new DOMParser().parseFromString(clean, 'text/html');
  linkCitationMarkers(doc, new Set(linkableCitations));
  for (const anchor of Array.from(doc.querySelectorAll('a[href]:not(.cite)'))) {
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
  }
  return doc.body.innerHTML;
}

const MARKER = /\[(\d{1,3})\]/g;

function linkCitationMarkers(doc: Document, linkable: ReadonlySet<number>): void {
  if (linkable.size === 0) {
    return;
  }
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent && !parent.closest('code, pre, a') && /\[\d{1,3}\]/.test(node.nodeValue ?? '')) {
      targets.push(node as Text);
    }
  }

  for (const textNode of targets) {
    const value = textNode.nodeValue ?? '';
    const fragment = doc.createDocumentFragment();
    let last = 0;
    for (const match of value.matchAll(MARKER)) {
      const index = Number(match[1]);
      if (!linkable.has(index)) {
        continue;
      }
      const start = match.index;
      fragment.append(value.slice(last, start));
      const anchor = doc.createElement('a');
      anchor.className = 'cite';
      anchor.setAttribute('href', `#source-${index}`);
      anchor.setAttribute('data-cite', String(index));
      anchor.setAttribute('aria-label', `Source ${index}`);
      anchor.textContent = `[${index}]`;
      fragment.append(anchor);
      last = start + match[0].length;
    }
    fragment.append(value.slice(last));
    textNode.replaceWith(fragment);
  }
}
