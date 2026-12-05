import { SseParser, type SseMessage } from './sse-parser';

function feedAll(chunks: readonly string[]): SseMessage[] {
  const parser = new SseParser();
  return chunks.flatMap((chunk) => parser.push(chunk));
}

describe('SseParser', () => {
  it('parses a complete event', () => {
    expect(feedAll(['event: delta\ndata: {"text":"hi"}\n\n'])).toEqual([
      { event: 'delta', data: '{"text":"hi"}' },
    ]);
  });

  it('parses several events in one chunk', () => {
    const events = feedAll(['event: a\ndata: 1\n\nevent: b\ndata: 2\n\n']);
    expect(events.map((e) => e.event)).toEqual(['a', 'b']);
  });

  it('reassembles an event split at every possible byte boundary', () => {
    const text = 'event: delta\ndata: {"text":"a [1] b"}\n\nevent: done\ndata: {}\n\n';
    for (let cut = 1; cut < text.length; cut++) {
      const events = feedAll([text.slice(0, cut), text.slice(cut)]);
      expect(events).toEqual([
        { event: 'delta', data: '{"text":"a [1] b"}' },
        { event: 'done', data: '{}' },
      ]);
    }
  });

  it('works when the input arrives one character at a time', () => {
    const text = 'event: delta\r\ndata: x\r\n\r\n';
    expect(feedAll(Array.from(text))).toEqual([{ event: 'delta', data: 'x' }]);
  });

  it('accepts CRLF and lone CR line endings', () => {
    expect(feedAll(['event: a\r\ndata: 1\r\n\r\n'])).toEqual([{ event: 'a', data: '1' }]);
    expect(feedAll(['event: a\rdata: 1\r\rdata: 2\n\n'])).toEqual([
      { event: 'a', data: '1' },
      { event: 'message', data: '2' },
    ]);
  });

  it('holds back a trailing CR that may be the first half of CRLF', () => {
    const parser = new SseParser();
    expect(parser.push('event: a\ndata: 1\n\r')).toEqual([]);
    expect(parser.push('\n')).toEqual([{ event: 'a', data: '1' }]);
  });

  it('joins multi-line data with a newline', () => {
    expect(feedAll(['event: a\ndata: line one\ndata: line two\n\n'])).toEqual([
      { event: 'a', data: 'line one\nline two' },
    ]);
  });

  it('ignores comment lines such as keep-alive heartbeats', () => {
    expect(feedAll([': keep-alive\n\n', 'event: a\n: mid-event comment\ndata: 1\n\n'])).toEqual([
      { event: 'a', data: '1' },
    ]);
  });

  it('strips only one leading space from a value', () => {
    expect(feedAll(['event: a\ndata:  two spaces\n\n'])).toEqual([
      { event: 'a', data: ' two spaces' },
    ]);
    expect(feedAll(['event: a\ndata:nospace\n\n'])).toEqual([{ event: 'a', data: 'nospace' }]);
  });

  it('defaults the event name to "message" and resets it between events', () => {
    expect(feedAll(['data: 1\n\nevent: b\ndata: 2\n\ndata: 3\n\n'])).toEqual([
      { event: 'message', data: '1' },
      { event: 'b', data: '2' },
      { event: 'message', data: '3' },
    ]);
  });

  it('ignores unknown fields and events without data', () => {
    expect(feedAll(['id: 7\nretry: 100\nfoo: bar\n\nevent: only-name\n\n'])).toEqual([]);
  });

  it('drops an event left open when the stream ends', () => {
    expect(feedAll(['event: done\ndata: {}\n'])).toEqual([]);
  });

  it('strips a byte order mark at the start of the stream', () => {
    expect(feedAll(['﻿event: a\ndata: 1\n\n'])).toEqual([{ event: 'a', data: '1' }]);
  });

  it('keeps multi-byte characters intact', () => {
    expect(feedAll(['event: delta\ndata: {"text":"Mysliwiec ✓"}\n\n'])).toEqual([
      { event: 'delta', data: '{"text":"Mysliwiec ✓"}' },
    ]);
  });
});
