# Docs Assistant - HTTP API Contract v1

Normative. The API repo implements it, the web repo consumes it. If code and this file disagree, this file wins; change it by pull request to both repos. Words MUST, SHOULD, MAY follow RFC 2119.

## 1. General

- Base URL: `http://localhost:3000` in development. All paths start with `/api`. No version segment in v1; breaking changes will add `/api/v2`.
- Encoding: UTF-8. JSON field names are `camelCase`. Timestamps are ISO 8601 UTC strings. IDs are strings.
- No authentication in v1 (public demo). Protection is rate limiting and a daily budget (section 7).
- Every response carries `X-Request-Id` (UUID v4). If the client sends `X-Request-Id` matching `^[A-Za-z0-9-]{8,64}$` the server reuses it; otherwise it generates one.
- Unknown routes: 404 with the error envelope, code `not_found`. Unsupported method: 405, code `method_not_allowed`.

## 2. Error envelope

Every non-2xx JSON response, and the SSE `error` event payload, uses this shape:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "messages[2].content must be at most 500 characters.",
    "requestId": "7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11",
    "retryable": false,
    "details": [{ "path": "messages.2.content", "issue": "too_big" }]
  }
}
```

`details` is optional (only for `invalid_request`: array of `{ path, issue }`). `message` is safe for display and never contains upstream error text, stack traces, or secrets.

| HTTP | code | retryable | When |
|---|---|---|---|
| 400 | `invalid_request` | false | Body fails validation |
| 404 | `not_found` | false | Unknown route |
| 405 | `method_not_allowed` | false | |
| 413 | `payload_too_large` | false | Body over 32 KB |
| 415 | `unsupported_media_type` | false | `POST /api/chat` without `Content-Type: application/json` |
| 429 | `rate_limited` | true | Per-IP limit exceeded; `Retry-After` present |
| 429 | `budget_exceeded` | false | Daily spend cap reached; `Retry-After` = seconds to next UTC midnight |
| 500 | `internal_error` | false | Unexpected failure |
| 502 | `upstream_error` | true | Claude API failed or key rejected |
| 503 | `upstream_overloaded` | true | Claude API 429/529 after retries |
| 504 | `upstream_timeout` | true | No first token within `FIRST_TOKEN_TIMEOUT_MS` or request over `REQUEST_TIMEOUT_MS` |

The same codes appear in the SSE `error` event when the failure happens after the stream started (the HTTP status was already 200).

## 3. GET /api/health

Response 200, `Content-Type: application/json`:

```json
{
  "status": "ok",
  "version": "0.1.0",
  "uptimeSeconds": 1234,
  "model": "claude-sonnet-5-5",
  "llmMode": "live",
  "corpus": { "name": "nestjs-docs", "documents": 52, "chunks": 614, "builtAt": "2026-12-04T12:00:00.000Z" }
}
```

- `status` is `"ok"` when the corpus index is loaded and (in `live` mode) a key is configured; otherwise 503 with `"status": "degraded"` and the same shape (no key material is ever shown). `llmMode` is `"live"` or `"fake"`.
- Does not call Anthropic. Not rate limited by the chat limiter (global limiter applies).

## 4. GET /api/sources

Response 200:

```json
{
  "corpus": {
    "name": "nestjs-docs",
    "title": "NestJS documentation (subset)",
    "license": "MIT",
    "licenseUrl": "https://github.com/nestjs/docs.nestjs.com/blob/master/LICENSE",
    "attribution": "Copyright (c) Kamil Myśliwiec and the NestJS contributors. Documentation source from github.com/nestjs/docs.nestjs.com, used under the MIT License. This project is not affiliated with or endorsed by NestJS.",
    "upstreamUrl": "https://github.com/nestjs/docs.nestjs.com",
    "upstreamCommit": "0000000000000000000000000000000000000000",
    "builtAt": "2026-12-04T12:00:00.000Z"
  },
  "sources": [
    {
      "id": "fundamentals/custom-providers",
      "title": "Custom providers",
      "url": "https://docs.nestjs.com/fundamentals/custom-providers",
      "chunkCount": 14
    }
  ]
}
```

`sources` is sorted by `id`. `upstreamCommit` is the real 40-character SHA in production (the zeros are an example). `url` is the public canonical page on docs.nestjs.com. Response may be cached: `Cache-Control: public, max-age=300`.

## 5. POST /api/chat

### 5.1 Request

Headers: `Content-Type: application/json`, `Accept: text/event-stream`. (Browsers cannot use `EventSource` for POST; the web app uses `fetch` and reads `response.body`.)

```json
{
  "messages": [
    { "role": "user", "content": "How do I register a custom provider with useFactory?" }
  ]
}
```

Rules (violations return 400 `invalid_request`):
- `messages`: array, 1 to 10 items, strictly alternating is NOT required, but the last item MUST have `role: "user"`.
- `role`: `"user"` or `"assistant"`. `content`: string, no NUL characters, 1 to 500 characters after trimming when `role` is `"user"` (`MAX_QUESTION_CHARS`, SPEC AC-1.5) and 1 to 2000 when `role` is `"assistant"` (`MAX_MESSAGE_CHARS`).
- No other fields are allowed (unknown keys are rejected).
- The server is stateless: the client sends the history it wants considered. The assistant `content` sent back is the plain answer text as received (citation markers like `[1]` included); the server ignores markers in history.

### 5.2 Response (success path)

HTTP 200 with headers:

```
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no
X-Request-Id: <uuid>
RateLimit-Limit: 10
RateLimit-Remaining: 9
RateLimit-Reset: 42
```

Body is a standard SSE stream: each event is `event: <name>\n` + `data: <single-line JSON>\n` + blank line. `data` is always one line of JSON (no embedded newlines; JSON escapes them). Comment lines starting with `:` (heartbeat `: keep-alive`, every 15 s) MUST be ignored by clients. There is no `id:` or `retry:` field; reconnection is not supported (the client re-sends the request).

### 5.3 Event order

Exactly one of these sequences, then the server closes the connection:

1. Answer: `meta`, `delta` (1 or more), `citation` (0 or more), `usage`, `done`
2. Refusal: `meta`, `delta` (exactly one, the fixed refusal text), `usage`, `done`. No `citation` events.
3. Failure after start: `meta` (optional, if it was already sent), any prior `delta`s, then `error`. Nothing follows `error`; no `usage` and no `done`.

### 5.4 Events

**`meta`** - first event. Describes what retrieval found, before any text.

```
event: meta
data: {"requestId":"7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11","model":"claude-sonnet-5-5","retrieval":{"query":"How do I register a custom provider with useFactory?","topK":6,"retrievalMs":3,"topScore":14.82,"minScore":4.0,"sources":[{"index":1,"sourceId":"fundamentals/custom-providers","chunkId":"fundamentals/custom-providers#4","title":"Custom providers","heading":"Custom providers > Factory providers: useFactory","url":"https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory","score":14.82}]}}
```

Fields: `retrieval.sources` is the ordered list of chunks given to the model (empty when the threshold gate refused). `index` is the 1-based number the model uses in `[n]` markers. `model` is the configured model, or `"none"` when no model call is made (threshold refusal).

**`delta`** - a piece of answer text, in order. Concatenate all `text` values to get the answer. Text is Markdown (paragraphs, lists, inline code, fenced code). It may contain citation markers like `[1]` or `[1][3]`.

```
event: delta
data: {"text":"Use `useFactory` to build a provider "}
```

Deltas are not aligned to words or markers; a marker such as `[1]` may be split across two deltas, so clients MUST concatenate before parsing markers.

**`citation`** - emitted after the last `delta`, once per distinct source actually cited in the final answer (only markers that map to a retrieved source; invalid markers were dropped by the server before this point, and the answer text already streamed may still contain them only if the model emitted an out-of-range number, see note). Order: by first appearance in the answer.

```
event: citation
data: {"index":1,"sourceId":"fundamentals/custom-providers","chunkId":"fundamentals/custom-providers#4","title":"Custom providers","heading":"Custom providers > Factory providers: useFactory","url":"https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory","snippet":"Factory providers: useFactory ... The useFactory syntax allows for creating providers dynamically."}
```

`snippet` is at most 300 characters of the chunk text (plain text). Note: the server streams text as it arrives, so it cannot retract a bad marker already sent. The client MUST render a marker `[n]` as a link only if a `citation` event with `index: n` exists; otherwise show it as plain text. The final server log records the invalid marker.

**`usage`** - after the last citation.

```
event: usage
data: {"model":"claude-sonnet-5-5","inputTokens":2310,"outputTokens":187,"cacheReadTokens":0,"cacheCreationTokens":0,"costUsd":0.0123,"costEstimated":true,"pricingVersion":"2026-12-04","latencyMs":2410,"timeToFirstTokenMs":640}
```

All token fields are integers. `costUsd` is a number with at most 6 decimals, or `null` if the model has no entry in the pricing table (then `pricingVersion` is `null`). `costEstimated` is always `true` (computed from the local price table, not billing data). For a threshold refusal: tokens are `0`, `costUsd` is `0`, `timeToFirstTokenMs` is `null`.

**`done`** - last event on success.

```
event: done
data: {"requestId":"7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11","finishReason":"answered","refusalReason":null,"citedSourceIds":["fundamentals/custom-providers"]}
```

`finishReason`: `"answered"`, `"refused"`, or `"truncated"` (stopped by `max_tokens`; the answer may end mid-sentence). `refusalReason`: `null`, `"no_sources"` (threshold gate, no model call), or `"model_declined"` (the model judged the sources insufficient). `citedSourceIds` is empty for refusals.

**`error`** - terminal failure after the stream started. Payload is the standard envelope.

```
event: error
data: {"error":{"code":"upstream_timeout","message":"The model took too long to respond. Please try again.","requestId":"7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11","retryable":true}}
```

### 5.5 Full example streams (canonical fixtures)

Both repos copy these into `contract-fixtures/` as `answer.sse`, `refusal.sse`, `error.sse`, `rate-limited.json`. Lines are shown wrapped for readability; in the files each `data:` is one line.

`answer.sse`:

```
event: meta
data: {"requestId":"7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11","model":"claude-sonnet-5-5","retrieval":{"query":"How do I register a custom provider with useFactory?","topK":6,"retrievalMs":3,"topScore":14.82,"minScore":4.0,"sources":[{"index":1,"sourceId":"fundamentals/custom-providers","chunkId":"fundamentals/custom-providers#4","title":"Custom providers","heading":"Custom providers > Factory providers: useFactory","url":"https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory","score":14.82},{"index":2,"sourceId":"fundamentals/injection-scopes","chunkId":"fundamentals/injection-scopes#2","title":"Injection scopes","heading":"Injection scopes > Provider hierarchy","url":"https://docs.nestjs.com/fundamentals/injection-scopes","score":6.1}]}}

event: delta
data: {"text":"Register it with `provide` and `useFactory`, "}

event: delta
data: {"text":"and list dependencies in `inject` [1]. "}

event: delta
data: {"text":"The factory can also be `async` [1]."}

event: citation
data: {"index":1,"sourceId":"fundamentals/custom-providers","chunkId":"fundamentals/custom-providers#4","title":"Custom providers","heading":"Custom providers > Factory providers: useFactory","url":"https://docs.nestjs.com/fundamentals/custom-providers#factory-providers-usefactory","snippet":"The useFactory syntax allows for creating providers dynamically. The actual provider will be supplied by the value returned from a factory function."}

event: usage
data: {"model":"claude-sonnet-5-5","inputTokens":2310,"outputTokens":64,"cacheReadTokens":0,"cacheCreationTokens":0,"costUsd":0.0079,"costEstimated":true,"pricingVersion":"2026-12-04","latencyMs":2410,"timeToFirstTokenMs":640}

event: done
data: {"requestId":"7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11","finishReason":"answered","refusalReason":null,"citedSourceIds":["fundamentals/custom-providers"]}
```

`refusal.sse` (threshold gate, no model call):

```
event: meta
data: {"requestId":"1c9a3e52-4f0b-4d35-8f55-0d6e2a9b7a10","model":"none","retrieval":{"query":"What is the capital of France?","topK":6,"retrievalMs":2,"topScore":0.4,"minScore":4.0,"sources":[]}}

event: delta
data: {"text":"I can't answer that from the NestJS documentation I have. Try asking about NestJS modules, providers, controllers, pipes, guards, or testing."}

event: usage
data: {"model":"none","inputTokens":0,"outputTokens":0,"cacheReadTokens":0,"cacheCreationTokens":0,"costUsd":0,"costEstimated":true,"pricingVersion":"2026-12-04","latencyMs":3,"timeToFirstTokenMs":null}

event: done
data: {"requestId":"1c9a3e52-4f0b-4d35-8f55-0d6e2a9b7a10","finishReason":"refused","refusalReason":"no_sources","citedSourceIds":[]}
```

A `model_declined` refusal looks the same except `meta.model` is the real model, `usage` has real token counts, `refusalReason` is `"model_declined"`, and the `delta` text is the same fixed refusal sentence (the server suppresses the model's own text).

`error.sse`:

```
event: meta
data: {"requestId":"5d2b7c11-9e3a-4a58-b1d4-77f0c0a1e222","model":"claude-sonnet-5-5","retrieval":{"query":"How do guards work?","topK":6,"retrievalMs":2,"topScore":11.3,"minScore":4.0,"sources":[]}}

event: error
data: {"error":{"code":"upstream_timeout","message":"The model took too long to respond. Please try again.","requestId":"5d2b7c11-9e3a-4a58-b1d4-77f0c0a1e222","retryable":true}}
```

`rate-limited.json` (HTTP 429, headers `Retry-After: 37`, `RateLimit-Limit: 10`, `RateLimit-Remaining: 0`, `RateLimit-Reset: 37`):

```json
{"error":{"code":"rate_limited","message":"Too many requests. Try again in 37 seconds.","requestId":"0f4e8a7c-2b61-4c0e-9a3d-52b3c8d1f333","retryable":true}}
```

### 5.6 Failures before the stream starts

Validation, rate limit, budget, and media-type errors return the JSON envelope with the HTTP status from section 2 and `Content-Type: application/json`, not SSE. A client MUST check `response.ok` and the `Content-Type` before parsing SSE.

### 5.7 Cancellation

The client cancels by aborting the `fetch` (`AbortController`). The server detects the closed connection and aborts the upstream Claude call; no `usage` is reported for aborted requests (it is logged server-side).

## 6. Web client parsing rules

- Parse SSE by splitting on a blank line (`\n\n`, also accept `\r\n\r\n`); within an event read `event:` and `data:` lines; ignore comment lines and unknown event names (forward compatibility); `JSON.parse` the `data`.
- Build the answer by concatenating `delta.text` in order; render Markdown; link `[n]` markers only if a matching `citation.index` exists.
- Stop reading on `done` or `error`. If the connection ends without either, treat as `error` with code `connection_lost` (client-side code, retryable).
- Display `usage` after `done`: tokens in/out and `costUsd` formatted as USD with an "estimated" label; show `-` when `costUsd` is `null`.
- `finishReason: "refused"` renders the refusal style (no citations list). `"truncated"` shows a note "Answer was cut off".

## 7. Rate limiting and budget

Per client IP (the API's `TRUST_PROXY` setting decides which IP is used). Fixed window of 60 seconds.

- `POST /api/chat`: `RATE_LIMIT_CHAT_PER_MINUTE` (default 10).
- All other routes: `RATE_LIMIT_GLOBAL_PER_MINUTE` (default 60), counted separately.
- Every response from a limited route, including 429s, carries:
  - `RateLimit-Limit`: the window's request limit (integer)
  - `RateLimit-Remaining`: requests left in the window (integer, never negative)
  - `RateLimit-Reset`: whole seconds until the window resets
- A 429 also carries `Retry-After` (seconds, integer) and the envelope with `rate_limited`.
- `budget_exceeded` (429) applies to `POST /api/chat` only, when the estimated daily spend has reached `DAILY_BUDGET_USD`.
- `OPTIONS` preflights are not counted.

## 8. CORS

- Allowed origins: exactly the comma-separated list in `CORS_ORIGIN` (default `http://localhost:4200`). A request from another origin gets no CORS headers. The value `*` is refused at startup.
- `Access-Control-Allow-Methods: GET, POST, OPTIONS`
- `Access-Control-Allow-Headers: Content-Type, Accept, X-Request-Id`
- `Access-Control-Expose-Headers: X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After`
- `Access-Control-Max-Age: 600`; no credentials (`Access-Control-Allow-Credentials` is never sent); `Vary: Origin`.
- The preflight for `POST /api/chat` returns 204.

## 9. Compatibility

Additive changes (new optional response fields, new event names) are allowed in v1; clients MUST ignore unknown fields and unknown events. Removing or renaming anything requires v2.
