/** Builds fetch responses for tests: streams delivered in chosen chunks, or JSON errors. */

export function sseResponse(
  chunks: readonly string[],
  options: { failAfterChunks?: number } = {},
): Response {
  const encoder = new TextEncoder();
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (options.failAfterChunks !== undefined && sent >= options.failAfterChunks) {
        controller.error(new TypeError('network error'));
        return;
      }
      const next = chunks[sent];
      if (next === undefined) {
        controller.close();
        return;
      }
      sent++;
      controller.enqueue(encoder.encode(next));
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Request-Id': 'test-id' },
  });
}

export function jsonResponse(
  body: string,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Splits text into pieces of `size` characters, to simulate arbitrary network chunking. */
export function chunked(text: string, size: number): string[] {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    pieces.push(text.slice(i, i + size));
  }
  return pieces;
}
