# Docs Assistant - web

Angular chat UI for **Docs Assistant**, a question-answering assistant over a public, openly licensed
documentation corpus (a subset of the NestJS documentation). Answers stream in as they are written,
cite the passages they came from, and the assistant says so when the docs do not cover a question.

This repository is the browser half. The backend that retrieves passages, calls the model, and holds
the only API key is [`docs-assistant-api`](https://github.com/ravenwill/docs-assistant-api).

- **No secret in the browser.** The web app has no API key and never talks to a model provider. It
  only calls `/api/*` on the backend ([ADR-0001](docs/adr/ADR-0001-bff-holds-the-key.md) in the planning set). A script scans every build for keys and provider hosts.
- **Streaming over `fetch`.** Server-Sent Events over a POST request, read with a `ReadableStream`
  and a small tested parser (partial chunks, multi-line data, heartbeats, error events).
- **Safe by construction.** Model output is Markdown rendered through `marked` and DOMPurify with an
  allow-list, https-only links, and no raw HTML. Citation markers become links only after the
  matching `citation` event has arrived.
- **Honest states.** Loading, refusal, rate limit, daily budget, upstream errors, dropped
  connections and user cancellation each have their own state. A half answer is never shown as a
  complete one.

Stack: Angular 22 (standalone components, signals, OnPush, zoneless), TypeScript 6.0 (strict),
Vitest, Playwright. No UI framework: one small global stylesheet.

## Quick start (about 2 minutes, no key)

Requirements: Node 24 or newer (`.nvmrc` says 26) and npm.

```bash
git clone https://github.com/ravenwill/docs-assistant-web.git
cd docs-assistant-web
npm ci

# Terminal 1: a local mock of the API, built from the contract examples
npm run start:mock        # http://localhost:3000

# Terminal 2: the app
npm start                 # http://localhost:4200
```

Open http://localhost:4200 and click an example question. With the mock, the words in a question
choose the scenario, so you can see every state:

| Type this               | You get                                                                       |
| ----------------------- | ----------------------------------------------------------------------------- |
| anything else           | a streamed answer with citations and a usage line                             |
| `...capital of France?` | a refusal ("Not covered by the docs"), no model call                          |
| `declined`              | a refusal after retrieval, with the closest passages                          |
| `slow`                  | the same answer, one event every 0.6 s, so streaming and Stop are easy to see |
| `timeout`               | an upstream error after the stream started, with retry                        |
| `drop`                  | the connection is cut mid-answer                                              |
| `ratelimit`             | HTTP 429 with a 3 second countdown                                            |
| `budget`                | HTTP 429, daily budget used up                                                |
| `invalid`               | HTTP 400 with the API's safe message                                          |
| `truncated`             | an answer cut off by the token limit                                          |
| `marker`                | an answer with a `[4]` marker that has no citation, shown as plain text       |
| `xss`                   | hostile Markdown and HTML, rendered harmlessly                                |

## Running against the real API

1. Start `docs-assistant-api` (it needs no key in `LLM_MODE=fake`; set a key only in that repo's
   environment, never here). Its default `CORS_ORIGIN` is `http://localhost:4200`.
2. Make sure `apiBaseUrl` in `src/environments/environment.development.ts` points at it (default
   `http://localhost:3000`).
3. `npm start`.

For a production build set `apiBaseUrl` in `src/environments/environment.ts` before `npm run build`
and add the site origin to the API's `CORS_ORIGIN`. The value is public by nature; keep secrets out of
these files.

## What the UI does

Everything below is covered by unit tests, Playwright tests, or both.

- **Empty state.** Explains what the assistant does and offers three example questions, one of which
  is deliberately out of scope so a reviewer can see a refusal in two clicks.
- **Asking.** A labelled text box: Enter sends, Shift+Enter adds a line. An empty question shows
  "Please enter a question." and sends nothing. Over 500 characters shows a live counter and a
  message, and sends nothing.
- **Loading.** "Searching the docs..." with a spinner until the first text arrives, then the answer
  grows as it streams. The answer region is `aria-busy` while streaming. The box is disabled and a
  Stop button replaces Ask; when the answer finishes the box is enabled and focused again.
- **Answer.** Markdown (paragraphs, lists, inline code, fenced code, tables, links). Markers like
  `[1]` stay plain text until the matching citation event arrives, then become links. Activating a
  marker opens and highlights that source and moves keyboard focus to it. Markers with no matching
  citation never turn into links.
- **Sources.** Each cited source shows title, section, a link to the original page (https only, new
  tab, `noopener noreferrer`) and a "Show excerpt" toggle with the cited text. A collapsed
  "Retrieved passages" list shows what retrieval returned, cited or not.
- **Usage.** A compact line under every finished answer: model, tokens in and out, estimated cost
  (labelled "estimated"; "-" when the API has no price for the model) and latency. Refusals without
  a model call read "No model call" and $0.00.
- **Refusal.** A distinct amber panel titled "Not covered by the docs" with the assistant's sentence
  and a rephrasing hint, no citations, and the closest passages when retrieval found some.
- **Truncated answer.** A note, "Answer was cut off.", under the text.
- **Errors.** A red alert with a clear title, a plain message, the request id for support, and a
  Retry button when retrying makes sense:
  - upstream timeout, overload or failure (also when it happens mid-stream);
  - connection lost (the stream ended without `done` or `error`) and network failure (the server
    cannot be reached);
  - a request the API rejected, showing the API's safe message.
    Text received before a failure stays visible but is labelled "Incomplete answer" and visually
    dashed, and no usage line is shown.
- **Rate limit (HTTP 429).** "Slow down a little", the wait taken from `Retry-After`, and a
  countdown on the Ask and Retry buttons. Input is unblocked automatically when it reaches zero.
- **Daily budget (429 `budget_exceeded`).** "Temporarily unavailable" with the approximate time
  until reset. No Retry button and no countdown, since waiting a few seconds will not help.
- **Stopping.** Stop aborts the request (the server cancels the model call) and the turn reads
  "Stopped before the answer finished." with an Ask again action.
- **Follow-ups.** Finished turns are sent back as history (last 10 messages, assistant text capped at
  2000 characters). "New conversation" clears everything. Nothing is persisted: a reload starts
  fresh.
- **Sources and licence page** (`/sources`). Corpus title, attribution, licence link, upstream
  snapshot commit, the list of pages and whether the API is in stub or live mode. The footer on every
  page carries the licence and "not affiliated with or endorsed by NestJS" notice.
- **Responsive and themed.** Single column, usable from phone width up, no horizontal scrolling. Light
  and dark colour schemes follow the operating system; reduced-motion is respected.

## Architecture

```mermaid
flowchart LR
  U[User] --> UI

  subgraph Web["docs-assistant-web (this repo)"]
    direction TB
    UI["ChatPage, Composer,<br/>TurnComponent, CitationList"] --> Store["ChatStore<br/>(signals: turns, cooldown)"]
    Store --> Stream["ChatStreamService<br/>fetch + ReadableStream"]
    Stream --> Parser["SseParser<br/>(pure, chunk-safe)"]
    Parser --> Events["parseChatEvent<br/>(validates payloads)"]
    UI --> MD["renderMarkdown<br/>marked + DOMPurify<br/>https-only, citation links"]
    Sources["SourcesPage"] --> Client["ApiClient<br/>GET health, sources"]
  end

  Stream -- "POST /api/chat (SSE)" --> API
  Client -- "GET /api/sources, /api/health" --> API["docs-assistant-api<br/>(NestJS BFF)"]
  API --> LLM[(Model provider)]
```

Flow of one question:

1. `Composer` validates the text (non-empty, at most 500 characters) and emits it.
2. `ChatStore.send` appends a turn, builds the history, and iterates `ChatStreamService.stream`.
3. The service POSTs `{ messages }`, checks `response.ok` and the content type, then feeds decoded
   chunks to `SseParser`. Each complete event is validated and typed (`meta`, `delta`, `citation`,
   `usage`, `done`, `error`); unknown events are ignored, malformed ones become an error.
4. The store folds events into the turn. `TurnComponent` renders the answer through the markdown
   pipe, the sources through `CitationList`, and the usage through `UsageBadge`.
5. The stream must end with `done` or `error`. If it does not, the turn fails with `connection_lost`.

Source layout:

```
src/app/
  core/api/        contract.ts (types), sse-parser.ts, chat-events.ts, chat-stream.service.ts,
                   api.client.ts, api-error.ts
  core/error/      error-mapper.ts (error code -> message)
  features/chat/   chat.page, chat.store, composer, turn, citation-list, usage-badge, error-notice
  features/sources/ sources.page
  shared/          markdown.ts, safe-markdown.pipe.ts, format.ts
contract-fixtures/ SSE examples copied from the API contract (+ web-only variants in extra/)
e2e/               Playwright specs and the mock API server
scripts/           bundle secret scan, contract fixture check
```

## Design decisions and trade-offs

- **`fetch` instead of `EventSource`.** `EventSource` cannot send a POST body or custom headers, and
  putting the question in a URL would leak it into logs. The cost is writing and testing a parser,
  which is small and covered by unit tests, including every possible chunk split.
- **A store of signals, not NgRx.** One conversation, one store service. Signals keep it readable,
  and every state is a plain object that is easy to assert on in tests.
- **No automatic retry for chat requests.** A retried POST could spend tokens twice. The user decides,
  with a Retry button. Only the idempotent GET calls retry once on network errors.
- **Citations link late on purpose.** The server streams text before it can validate markers, so a
  marker may name a source that was never retrieved. Linking only after the `citation` event keeps
  every clickable marker honest (AC-2.2).
- **Sanitise after Markdown, then post-process.** `marked` can pass HTML through, so DOMPurify runs
  on its output with a tag allow-list, only `href` and `title` attributes, and an https-only URL
  rule. Marker links are created afterwards from our own code, so model text can never forge one.
- **One global stylesheet.** Model output is injected as HTML, which Angular's emulated style
  encapsulation does not reach, so scoping styles per component would not work for the answer.
- **Zoneless.** Signals drive change detection; there is no `zone.js` dependency.
- **Mock API in a real server.** The e2e tests run the real dev server against a small Node mock, so
  CORS, headers, chunk boundaries and dropped sockets are exercised for real instead of being
  simulated in the browser.

## Development

| Command                                   | What it does                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| `npm start`                               | Dev server on http://localhost:4200                                              |
| `npm run start:mock`                      | Mock API on http://localhost:3000 (`MOCK_API_PORT` to change)                    |
| `npm test`                                | Unit and component tests (Vitest through the Angular builder)                    |
| `npm run e2e`                             | Playwright against the dev server and the mock API (desktop and phone viewports) |
| `npm run lint`                            | ESLint with type-checked rules, `angular-eslint`, zero warnings allowed          |
| `npm run format:check` / `npm run format` | Prettier                                                                         |
| `npm run build`                           | Production build into `dist/docs-assistant-web/browser`                          |
| `npm run scan:bundle`                     | Fails if the build contains keys, secrets, or model-provider references          |
| `npm run contract:check`                  | Validates `contract-fixtures/` against the contract rules                        |

First e2e run: `npx playwright install chromium`.

Code standards (from the project conventions): strict TypeScript with `noUncheckedIndexedAccess` and
`exactOptionalPropertyTypes`, no `any`, standalone components, signals, `OnPush`, new control flow,
`da-` selector prefix, Conventional Commits. Model output reaches `innerHTML` in exactly one place,
the `safeMarkdown` pipe.

### Testing

- **Unit and component tests** cover the SSE parser (including splitting input at every byte
  boundary), event validation against the contract fixtures, the streaming service (partial chunks,
  multi-byte characters, dropped connections, 4xx and 5xx responses, aborts), the chat store (history,
  retry, stop, rate-limit countdown), the Markdown pipeline (XSS vectors, unsafe URL schemes, citation
  marker rules), and every component state.
- **End-to-end tests** run the user stories against the mock API: US-1 (ask, stream, stop, input
  validation), US-2 (citations, excerpts, unsafe output), US-3 (refusals), the failure states (upstream
  error, dropped connection, network failure, rate limit, budget), US-8 (follow-ups, new conversation,
  reload) and the sources page.
- **Accessibility.** Playwright runs axe-core (WCAG 2.0, 2.1 and 2.2 A and AA rules) on the empty state,
  an answer with an open excerpt, a refusal, an error, a rate-limit notice and the sources page, in
  light and dark colour schemes, plus keyboard-only and landmark checks.
- **Contract.** The fixtures in `contract-fixtures/` are copied from the API contract; `contract:check`
  validates their structure and, when a copy of the contract is next to the repo, that the canonical
  examples are unchanged.

### Security notes

- No key, token, or provider URL exists in the source or the build. `npm run scan:bundle` checks the
  output (source maps included) on every CI run.
- The `.env.example` has no secrets. `.gitignore` excludes `.env*`, keys, and certificates, and CI runs
  gitleaks over the full history.
- Rendering rules are in `src/app/shared/markdown.ts` and tested with hostile inputs.
- Report a vulnerability by opening a private security advisory on the repository.

## Known limitations

- The API base URL is fixed at build time.
- Excerpts are available only for cited sources; retrieved but uncited passages show title, section,
  link and score (the contract's `meta` event has no text).
- Long answers are re-rendered on every delta. That is fine for answers of a few hundred words and
  is the first thing to optimise if answers grow.
- Assistant text sent as history is truncated to the contract's 2000 characters.
- No Lighthouse score is recorded yet; accessibility is checked with axe-core and manual keyboard
  tests, not with a screen reader on every platform.
- English only, by design (non-goal NG5).

## Licence and attribution

The code in this repository is MIT licensed, see [LICENSE](LICENSE).

The documentation the assistant answers from is the NestJS documentation, MIT licensed, copyright
Kamil Mysliwiec and the NestJS contributors, source `github.com/nestjs/docs.nestjs.com`. This project
is not affiliated with or endorsed by NestJS. The exact snapshot, licence text, and modifications are
recorded in the API repository and shown on the `/sources` page of the running app.
