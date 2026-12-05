# Docs Assistant - Architecture

Status: accepted - Owner: Willian Alves Andrioli (GitHub: ravenwill) - Date: 2026-12-04

Docs Assistant answers questions about a public, openly licensed documentation corpus. Every answer is grounded in retrieved passages, carries citations, and is refused when the corpus does not cover the question. The project exists to show AI-architecture judgement, so every non-obvious choice has an ADR in `planning/adr/`.

Related documents: `API-CONTRACT.md` (the normative HTTP contract), `CONVENTIONS.md`, `adr/ADR-0001..0006`. `SPEC.md` and `BACKLOG.md` are owned by the PM.

## 1. Two repositories

| Repo | Stack | Role |
|---|---|---|
| `ravenwill/docs-assistant-api` | NestJS 12, TypeScript | Backend-for-frontend (BFF): retrieval, prompt assembly, Claude calls, SSE streaming, guardrails, usage/cost tracking, rate limiting, evals, the corpus. |
| `ravenwill/docs-assistant-web` | Angular 22, TypeScript | Chat UI: streaming answer, citation list, refusal state, usage/cost display, error and rate-limit states. |

The two repos share nothing at build time. The only coupling is `API-CONTRACT.md` plus the example SSE fixtures it contains. Each repo copies the fixtures into its own tests (`contract-fixtures/`).

## 2. Components and data flow

```mermaid
flowchart LR
  U[User browser] --> W[Angular web app]
  W -- "POST /api/chat (SSE)<br/>GET /api/sources, /api/health" --> B[NestJS BFF]
  subgraph BFF [docs-assistant-api]
    direction TB
    RL[Rate limit + budget guard] --> V[Zod request validation]
    V --> G1[Input guardrails]
    G1 --> R[Retrieval: BM25 index in memory]
    R --> TH{Best score >= min?}
    TH -- no --> REF[Refusal: no LLM call]
    TH -- yes --> P[Prompt builder: system + delimited documents]
    P --> L[Claude client: stream, timeout, retry]
    L --> CP[Citation parser + validator]
    CP --> SSE[SSE writer]
    REF --> SSE
    L --> UC[Usage and cost calculator]
    UC --> SSE
  end
  B --> A[(Anthropic API)]
  C[(corpus/ markdown + chunks.json)] --> R
  X[Eval harness] -. same retrieval code .-> R
```

Request flow for `POST /api/chat`:

1. Rate limit and daily budget guard (per IP). Reject with 429 before any work.
2. Zod validation of the body (max 10 messages, user messages max 500 characters, assistant messages max 2000, last message from `user`).
3. Input guardrails (length, control characters, obvious injection markers are logged, never trusted).
4. Retrieval: query = last user message (plus the previous user message when the last one is under 40 characters, to resolve follow-ups). BM25 returns top-K chunks with scores.
5. Threshold gate: if the top score is below `RETRIEVAL_MIN_SCORE`, skip the model and stream a fixed refusal (`finishReason: "refused"`, `refusalReason: "no_sources"`). This is cheap and deterministic.
6. Prompt: fixed system prompt, then retrieved chunks inside `<document>` delimiters labelled `[1]..[K]`, then the conversation. No tools are given to the model.
7. Claude streaming call. Text deltas are forwarded to the client as they arrive. A sentinel (`[[NO_ANSWER]]` as the first characters) means the model judged the sources insufficient; it is suppressed and replaced with the fixed refusal.
8. After the stream: citation markers `[n]` are validated against the retrieved set; invalid markers are removed from the stored answer and reported in logs; `citation` events are emitted for distinct valid sources.
9. Usage: tokens from the Anthropic `usage` object, cost from `pricing.json`, latency. Emitted as the `usage` event, then `done`.

## 3. Key design decisions (one line each)

- API key only in the BFF process environment (ADR-0001).
- Lexical BM25 retrieval, in memory, no embeddings and no second AI provider (ADR-0002).
- SSE over `fetch` + `ReadableStream` for POST streaming (ADR-0003).
- Retrieval evals gate CI without any key; generation evals are optional with a secret (ADR-0004).
- Defence in depth against corpus prompt injection; model has no tools (ADR-0005).
- Usage and cost on every response; daily budget cap (ADR-0006).

## 4. Corpus

- Corpus: the NestJS documentation, markdown source from `https://github.com/nestjs/docs.nestjs.com` (directory `content/`), MIT licence. A curated subset (about 40 to 60 pages) is vendored at a pinned commit into `corpus/nestjs-docs/` in the API repo, with `corpus/LICENSE-nestjs-docs.txt` (upstream licence text) and `corpus/NOTICE.md` (source URL, commit SHA, retrieval date, list of modifications, statement that the project is not affiliated with or endorsed by NestJS).
- `scripts/build-corpus.ts` fetches the curated page list at the pinned SHA (list in `corpus/pages.json`), strips front matter and non-text components, writes `corpus/chunks.json` and `corpus/manifest.json`. Both are committed so CI and runtime need no network.
- Chunking: split on `##` and `###` headings; keep the heading path (`Page > H2 > H3`); target at most `CHUNK_MAX_CHARS` (default 1500) with paragraph-boundary splits and one paragraph of overlap; code blocks are never split mid-fence.
- Source ID: the page path without extension (for example `fundamentals/custom-providers`). Chunk ID: `<sourceId>#<n>`.
- `build-corpus` fails if any chunk matches the injection pattern list (ADR-0005).
- Nothing from any employer or client is used. Licence and attribution are shown by `GET /api/sources` and in the web footer.

## 5. Repository structure

### 5.1 `docs-assistant-api`

```
docs-assistant-api/
  .github/
    workflows/ci.yml                 lint, typecheck, unit, retrieval-eval, e2e (fake LLM), build, gitleaks
    workflows/eval-generation.yml    workflow_dispatch + weekly; needs secret ANTHROPIC_API_KEY
    dependabot.yml
    PULL_REQUEST_TEMPLATE.md
  corpus/
    nestjs-docs/                     vendored .md files (subset)
    pages.json                       curated list + pinned upstream SHA
    chunks.json  manifest.json       generated, committed
    LICENSE-nestjs-docs.txt  NOTICE.md
  evals/
    retrieval.jsonl                  question, expectedSourceIds, answerable
    generation.jsonl                 question, expectations, rubric tags
    injection.jsonl                  poisoned-chunk scenarios (fixtures, not in prod corpus)
    thresholds.json                  minimum recall@k, MRR, abstention accuracy
    rubric.md                        judge rubric (groundedness, citation support, refusal)
    run-retrieval.ts  run-generation.ts  report.ts
  scripts/build-corpus.ts
  contract-fixtures/                 SSE examples copied from API-CONTRACT.md
  src/
    main.ts                          bootstrap: helmet, CORS, trust proxy, shutdown hooks
    app.module.ts
    config/                          env.schema.ts (zod), config.module.ts, pricing.ts
    common/                          request-id middleware, http-exception filter, error codes, logger setup
    rate-limit/                      guard, headers interceptor, daily budget service
    health/                          health.controller.ts
    sources/                         sources.controller.ts, sources.service.ts
    chat/                            chat.controller.ts, chat.service.ts, chat.schema.ts (zod), sse-writer.ts
    retrieval/                       tokenizer.ts, bm25.ts, chunker.ts, corpus-loader.ts, retrieval.service.ts
    llm/                             llm.port.ts, anthropic.client.ts, fake.client.ts, prompt-builder.ts, citation-parser.ts
    guardrails/                      input-guard.ts, injection-patterns.ts, output-guard.ts
    usage/                           cost-calculator.ts, usage-tracker.ts
  test/                              e2e (supertest) using the fake LLM
  .env.example  .nvmrc  .gitignore  .prettierrc  eslint.config.mjs
  nest-cli.json  tsconfig.json  tsconfig.build.json  vitest.config.ts
  package.json  README.md  LICENSE (MIT)  SECURITY.md  docs/ (copies of planning docs and ADRs)
```

Module boundaries: `chat` depends on `retrieval`, `llm`, `guardrails`, `usage`. `retrieval` and `usage` do not depend on `llm`. `llm.port.ts` is the only seam to Claude; `fake.client.ts` implements it for tests and for `LLM_MODE=fake`. The eval harness imports `retrieval` directly (no HTTP).

### 5.2 `docs-assistant-web`

```
docs-assistant-web/
  .github/workflows/ci.yml           lint, test, build, playwright (mocked API)
  .github/dependabot.yml
  contract-fixtures/                 same SSE examples as the API repo
  e2e/                               Playwright specs; API mocked with page.route + fixtures
  src/
    main.ts  index.html  styles.scss
    environments/environment.ts  environment.development.ts   apiBaseUrl only
    app/
      app.config.ts  app.routes.ts  app.ts
      core/
        api/contract.ts              TypeScript types mirroring API-CONTRACT.md
        api/api.client.ts            health(), sources()
        api/chat-stream.service.ts   POST + fetch ReadableStream, SSE parser, AbortController
        api/sse-parser.ts            pure function, unit tested with fixtures
        error/error-mapper.ts        error code -> user message
      features/
        chat/                        chat.page.ts, message-list, message-bubble, composer,
                                     citation-list, usage-badge, refusal-notice, chat.store.ts (signals)
        sources/                     sources.page.ts (corpus, licence, attribution)
      shared/                        markdown-safe pipe, icons, layout
  eslint.config.js  .prettierrc  angular.json  tsconfig*.json  package.json
  .nvmrc  .gitignore  README.md  LICENSE (MIT)
```

Angular conventions: standalone components, signals for state, `ChangeDetectionStrategy.OnPush`, zoneless (do not add zone.js unless the generator did), new control flow (`@if`, `@for`), lazy routes. Answers render through a markdown pipe that sanitises with DOMPurify and allows only `https:` links; no raw HTML from the model is ever trusted.

## 6. Tooling and versions

Verified on 2026-12-04 with `npm view` against Node v26.14.0 / npm 11.21.3. Pin exact versions in `package.json` (no `^` on frameworks) and commit `package-lock.json`.

| Concern | Choice | Version | Note |
|---|---|---|---|
| Runtime | Node | 26.x (CI also 24.x) | `.nvmrc` = 26; Angular 22 needs `^22.22.3 \|\| ^24.15.0 \|\| >=26`; Vitest 5 needs `^22.12 \|\| ^24 \|\| >=26` |
| Language | TypeScript | **~6.0.3** | Do NOT use `latest` (7.0.2): Angular 22 compiler-cli requires `>=6.0 <6.1` and typescript-eslint 8.74 supports `<6.1.0` |
| API framework | @nestjs/core, common, platform-express | 12.6.3 | scaffold with `npx @nestjs/cli@12 new`; keep the module system the CLI generates |
| Nest CLI / schematics | @nestjs/cli / @nestjs/schematics | 12.0.15 / 12.0.17 | |
| Config | @nestjs/config | 12.1.1 | env validated with zod, not class-validator |
| Rate limiting | @nestjs/throttler | 6.8.0 | wrapped by our guard to emit contract headers |
| Claude SDK | @anthropic-ai/sdk | 1.17.0 | `messages.stream`; peer zod ^3.25 or ^4 |
| Validation | zod | 4.6.7 | one schema source for DTOs, env, and SSE payload tests |
| Logging | nestjs-pino + pino | 5.3.2 / 10.4.0 | JSON logs, redact `authorization`, never log prompts at info |
| Security headers | helmet | 8.3.0 | |
| Web framework | @angular/core and friends, @angular/cli, @angular/build | 22.3.2 / 22.3.0 / 22.3.0 | global CLI is 19.2.13: use `npx @angular/cli@22 new docs-assistant-web`, never the global `ng` for scaffolding |
| Web misc | rxjs, zone.js (only if needed) | 7.8.2, 0.16.3 | |
| Markdown (web) | marked, dompurify | 18.4.0, 3.5.1 | |
| Unit tests (api + web) | Vitest | 5.1.2 | api uses `unplugin-swc` 2.0.0 + `@swc/core` 1.16.22 so decorator metadata works; web uses Angular's Vitest unit-test builder; if `ng new` generates Karma, switch to Vitest |
| API e2e | supertest | 7.3.2 | against the Nest app with the fake LLM |
| Web e2e | @playwright/test | 1.65.2 | API mocked with fixtures; no key, no network |
| Coverage | @vitest/coverage-v8 | 5.1.2 | thresholds in config (api 80% lines on `src/retrieval`, `src/llm`, `src/usage`, `src/guardrails`) |
| Lint | eslint + typescript-eslint | 10.16.0 / 8.74.0 | flat config; web adds angular-eslint 22.8.0 |
| Format | prettier | 3.10.2 | single quotes, 100 columns, trailing commas |
| Hooks | husky, lint-staged, @commitlint/cli | 9.1.7, 17.6.3, 21.3.0 | pre-commit: lint-staged; commit-msg: commitlint |

Rule for the developer agents: if `npm install` reports an `EBADENGINE` or peer conflict, stop and report it instead of using `--force` or `--legacy-peer-deps`.

npm scripts (api): `start:dev`, `build`, `lint`, `format:check`, `typecheck`, `test`, `test:e2e`, `eval:retrieval`, `eval:generation`, `corpus:build`.
npm scripts (web): `start`, `build`, `lint`, `format:check`, `test`, `e2e`.

## 7. GitHub Actions

API `ci.yml` (on push to `main` and every PR, `permissions: contents: read`, concurrency cancels superseded runs):
1. `quality`: `npm ci`, `lint`, `format:check`, `typecheck`.
2. `test`: unit tests with coverage, then e2e (fake LLM).
3. `retrieval-eval`: `npm run eval:retrieval` compares to `evals/thresholds.json`; fails the build on regression; uploads `eval-report.md` as an artifact and writes it to the job summary.
4. `build`: `npm run build`.
5. `secrets`: gitleaks scan of full history.
6. `audit`: `npm audit --omit=dev --audit-level=high`.
Matrix for `test`: Node 24.x and 26.x. No job uses `ANTHROPIC_API_KEY`.

API `eval-generation.yml`: triggers `workflow_dispatch` and weekly cron. First step checks whether the secret is set and exits successfully with a notice if not. Runs `npm run eval:generation` with a cap (`EVAL_MAX_CASES`, `EVAL_MAX_USD`), uploads the report. Never runs on fork PRs.

Web `ci.yml`: `npm ci`, `lint`, `format:check`, `test`, `build`, then Playwright (Chromium only) with the API mocked. Optional later: deploy to GitHub Pages.

Both repos: Dependabot (npm weekly, GitHub Actions monthly), branch protection on `main` requiring the CI checks, squash merge only.

## 8. Environment variables

API (`.env.example` lists all with placeholders, no real values):

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Required when `LLM_MODE=live`. Server only. Never logged, never returned. |
| `LLM_MODE` | `live` | `live` or `fake` (deterministic canned client for dev, e2e, CI) |
| `CLAUDE_MODEL` | `claude-sonnet-5-5` | Model for answers |
| `CLAUDE_JUDGE_MODEL` | same as `CLAUDE_MODEL` | Model for generation-eval judge |
| `CLAUDE_MAX_OUTPUT_TOKENS` | `1024` | `max_tokens` per answer |
| `PORT` | `3000` | |
| `CORS_ORIGIN` | `http://localhost:4200` | Comma-separated allowed origins; `*` is rejected at startup |
| `TRUST_PROXY` | `false` | Set to hop count behind a proxy so rate limiting sees the real client IP |
| `RATE_LIMIT_CHAT_PER_MINUTE` | `10` | Per IP, `POST /api/chat` |
| `RATE_LIMIT_GLOBAL_PER_MINUTE` | `60` | Per IP, all other routes |
| `DAILY_BUDGET_USD` | `5` | Estimated spend cap per UTC day (all clients); `0` disables the cap |
| `CORPUS_DIR` | `./corpus` | |
| `RETRIEVAL_TOP_K` | `6` | Chunks sent to the model |
| `RETRIEVAL_MIN_SCORE` | calibrated by evals | BM25 score below which the model is not called |
| `CHUNK_MAX_CHARS` | `1500` | Used by `corpus:build` |
| `MAX_MESSAGES` | `10` | Per request |
| `MAX_MESSAGE_CHARS` | `2000` | Per assistant message in history |
| `MAX_QUESTION_CHARS` | `500` | Per user message (the question, SPEC AC-1.5) |
| `REQUEST_TIMEOUT_MS` | `60000` | Whole chat request |
| `FIRST_TOKEN_TIMEOUT_MS` | `15000` | Abort if Claude sends no text in time |
| `ANTHROPIC_MAX_RETRIES` | `2` | SDK retries before the first byte only |
| `PRICING_FILE` | `./pricing.json` | Per-model token prices |
| `LOG_LEVEL` | `info` | |

Web: `src/environments/environment.ts` holds only `apiBaseUrl` (`http://localhost:3000` in development). The web app has no secret and must never contain a key.

## 9. Errors, timeouts and retries

- One error envelope everywhere: `{ "error": { "code", "message", "requestId", "retryable", "details?" } }`. Codes are listed in `API-CONTRACT.md`. A global exception filter maps every thrown error, including Zod and Anthropic SDK errors, to that envelope; stack traces and upstream messages are never exposed.
- Before the first SSE byte, errors are normal HTTP responses with the right status. After streaming started, the status is already 200, so failures become a terminal `error` event followed by closing the stream.
- Timeouts: `REQUEST_TIMEOUT_MS` for the whole request; `FIRST_TOKEN_TIMEOUT_MS` for time to first text delta; an `AbortController` per request is aborted on client disconnect (`close` on the response), on timeout, and on shutdown, so no orphaned upstream calls keep spending tokens.
- Retries: the Anthropic SDK retries 408/409/429/5xx and connection errors with backoff, `maxRetries = ANTHROPIC_MAX_RETRIES`, only while no text has been forwarded. Once the first delta is sent there are no retries (the user would see duplicated or inconsistent text); emit `error` with `retryable: true` and let the user retry. Retrieval and validation are not retried (deterministic).
- Upstream mapping: Anthropic 429/529 -> 503 `upstream_overloaded`; timeout -> 504 `upstream_timeout`; 401/403 (bad key) -> 502 `upstream_error` (logged as critical, message generic); other 5xx -> 502 `upstream_error`.
- Heartbeat: a `: keep-alive` SSE comment every 15 seconds while waiting, to keep proxies from closing idle connections.
- Graceful shutdown: `app.enableShutdownHooks()`; on SIGTERM stop accepting, let in-flight streams finish up to 10 seconds, then abort.
- Web client: one automatic retry for `GET` calls on network errors; no automatic retry for `POST /api/chat`; shows a retry button for `retryable` errors; honours `Retry-After` for 429 by disabling the composer with a countdown; aborts the stream on navigation or "Stop".
- Observability: structured JSON logs with `requestId`, retrieval top scores, token counts, cost, latency, finish reason. No user message text or document text at `info`.
