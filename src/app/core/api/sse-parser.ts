export interface SseMessage {
  readonly event: string;
  readonly data: string;
}

/**
 * Incremental parser for the subset of Server-Sent Events used by the API
 * (https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream).
 *
 * Feed it text chunks of any size; it returns the events completed by each chunk. Chunks may split
 * a line, an event, or a CRLF pair anywhere. Comment lines (`: keep-alive`) are ignored, multiple
 * `data:` lines are joined with `\n`, and an event still open when the stream ends is dropped, as the
 * specification requires.
 */
export class SseParser {
  private buffer = '';
  private eventName = '';
  private dataLines: string[] = [];
  private started = false;

  push(chunk: string): SseMessage[] {
    this.buffer += chunk;
    if (!this.started && this.buffer.length > 0) {
      this.started = true;
      if (this.buffer.startsWith('﻿')) {
        this.buffer = this.buffer.slice(1);
      }
    }

    const messages: SseMessage[] = [];
    let cursor = 0;
    for (;;) {
      const end = this.findLineEnd(cursor);
      if (end === null) {
        break;
      }
      const line = this.buffer.slice(cursor, end.lineEnd);
      cursor = end.next;
      const message = this.processLine(line);
      if (message) {
        messages.push(message);
      }
    }
    this.buffer = this.buffer.slice(cursor);
    return messages;
  }

  /** Locates the next line terminator. A trailing CR is held back: it may be half of a CRLF. */
  private findLineEnd(from: number): { lineEnd: number; next: number } | null {
    for (let i = from; i < this.buffer.length; i++) {
      const ch = this.buffer[i];
      if (ch === '\n') {
        return { lineEnd: i, next: i + 1 };
      }
      if (ch === '\r') {
        if (i === this.buffer.length - 1) {
          return null;
        }
        return { lineEnd: i, next: this.buffer[i + 1] === '\n' ? i + 2 : i + 1 };
      }
    }
    return null;
  }

  private processLine(line: string): SseMessage | null {
    if (line === '') {
      return this.dispatch();
    }
    if (line.startsWith(':')) {
      return null;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'event') {
      this.eventName = value;
    } else if (field === 'data') {
      this.dataLines.push(value);
    }
    // `id` and `retry` are not used by this API; unknown fields are ignored.
    return null;
  }

  private dispatch(): SseMessage | null {
    const hasData = this.dataLines.length > 0;
    const message: SseMessage | null = hasData
      ? { event: this.eventName || 'message', data: this.dataLines.join('\n') }
      : null;
    this.eventName = '';
    this.dataLines = [];
    return message;
  }
}
