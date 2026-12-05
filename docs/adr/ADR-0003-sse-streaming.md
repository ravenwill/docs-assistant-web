# ADR-0003: Stream answers with Server-Sent Events over POST

Status: accepted - 2026-12-04

## Context
Answers take several seconds. Users need to see tokens as they arrive, and we need to attach structured data (retrieved sources, citations, usage and cost, errors) to the same response. The request must carry a chat history, so it is a POST.

## Decision
- `POST /api/chat` responds with `text/event-stream`. Typed events: `meta`, `delta`, `citation`, `usage`, `done`, `error` (payloads in `API-CONTRACT.md`).
- The web client uses `fetch` with a `ReadableStream` reader and a small SSE parser (the native `EventSource` cannot send POST bodies or custom headers). Cancellation is `AbortController`; the server aborts the upstream Claude call when the client disconnects.
- Errors before the first byte use normal HTTP status codes and the JSON envelope; errors afterwards use the terminal `error` event.
- Anti-buffering headers (`Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`) and a 15-second `: keep-alive` comment for proxies.
- No reconnection or `Last-Event-ID` support: a failed answer is re-requested by the user.
- Citations are sent after the text, once the final answer can be validated against the retrieved set.

## Consequences
- Positive: simple, HTTP-native, works with standard infrastructure and Nest controllers (`@Res()` with raw response writes); easy to test with fixtures; typed events keep the contract unambiguous.
- Negative: the client has to implement an SSE parser; some proxies buffer responses (mitigated by headers); citation markers can appear in text before their `citation` event, so the UI links markers only once the event arrives; a bad marker cannot be retracted after streaming.
- Resumable streams are out of scope.

## Alternatives rejected
- WebSockets: bidirectional features are not needed; more infrastructure and a custom protocol.
- Non-streaming JSON response: simplest, but poor perceived latency and no progressive UI.
- `EventSource` with GET and query-string messages: leaks the question into URLs and logs, hits URL length limits, and cannot set headers.
- Newline-delimited JSON over fetch: workable, but SSE is a documented standard with clear framing, comments for heartbeats, and tooling.
- Buffering the whole answer to validate citations before sending anything: removes the streaming benefit.
