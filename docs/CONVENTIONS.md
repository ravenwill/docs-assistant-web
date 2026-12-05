# Conventions

Applies to both repositories (`docs-assistant-api`, `docs-assistant-web`). All code, comments, commit messages, issues, PRs, and docs are in English.

## 1. Secrets: the non-negotiable rule

**No secret may ever be committed.** This includes `ANTHROPIC_API_KEY`, any token, password, private key, `.env` file, or real credential, in code, tests, fixtures, docs, screenshots, CI logs, or commit history.

- Only `.env.example` is committed, with empty or obviously fake placeholder values (`ANTHROPIC_API_KEY=`).
- `.gitignore` must contain `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `coverage/`, `dist/`, `node_modules/` from the first commit.
- The key lives only in the API process environment and in the GitHub repository secret `ANTHROPIC_API_KEY`. The web repo never needs a key.
- Tests and CI run with `LLM_MODE=fake`; real-key runs are manual or in the optional eval workflow.
- Never print the key or full request bodies in logs; the logger redacts `authorization`, `x-api-key`, and `ANTHROPIC_API_KEY`.
- gitleaks runs in CI and as a pre-commit hook where available. If a secret is ever committed: rotate it immediately in the Anthropic console, then clean history; deleting the commit is not enough.
- Never paste secrets into issues, PR descriptions, or chat with agents. Do not use `--force` flags to get past a failing secret scan.
- Corpus rule: only public, openly licensed documentation with licence and attribution recorded in `corpus/NOTICE.md`. Never material from an employer or client.

## 2. Code standards

- TypeScript `strict: true` plus `noUncheckedIndexedAccess`, `noImplicitOverride`, `exactOptionalPropertyTypes` where the framework allows. No `any` (use `unknown` and narrow); `@ts-expect-error` needs a reason comment. TypeScript is pinned to `~6.0.3` (see ARCHITECTURE section 6).
- ESLint flat config with `typescript-eslint` (type-checked rules) and, in web, `angular-eslint`. Warnings fail CI (`--max-warnings 0`). Prettier formats everything; formatting is never debated in review.
- Names: files `kebab-case.ts`; classes `PascalCase`; functions and variables `camelCase`; constants `UPPER_SNAKE_CASE` only for true constants; Angular selectors prefix `da-`.
- Small, single-purpose modules; depend on interfaces at boundaries (for example the `LlmClient` port). Pure functions for retrieval, chunking, parsing, and cost maths so they are trivially testable.
- All external input validated at the edge with zod (request bodies, env, corpus files, SSE payloads in tests). Environment is validated once at startup; fail fast with a clear message that never prints secret values.
- Errors: throw typed errors mapped by the global filter to the contract envelope; never swallow errors; never expose upstream messages to clients.
- NestJS: one module per feature, thin controllers, logic in providers, constructor injection, no business logic in the SSE writer. Logging via the Nest logger backed by pino.
- Angular: standalone components, signals, `OnPush`, new control flow syntax, no `any` in templates, no direct DOM access except through Angular APIs, no `innerHTML` except through the sanitising markdown pipe. Accessibility: keyboard operable, labelled controls, `aria-live="polite"` for the streaming answer, WCAG AA contrast.
- Comments explain why, not what. No dead code, no commented-out code, no TODO without an issue number.
- Dependencies: add sparingly, exact versions for frameworks, review the licence, run `npm audit`. Do not use `--force` or `--legacy-peer-deps`.

## 3. Testing

- Vitest for unit tests (`*.spec.ts` next to the source), supertest for API e2e, Playwright for web e2e with the API mocked from `contract-fixtures/`.
- Test the contract: API tests assert real stream output against the zod schemas of every event; web tests parse the same fixtures.
- No test may call the real Anthropic API or the network. Time and randomness are injected.
- Bug fix = failing test first, then fix.
- Coverage gate (API): 80% lines on `retrieval`, `llm`, `usage`, `guardrails`. Retrieval eval thresholds must pass.

## 4. Git: branches, commits, pull requests

- `main` is always releasable and protected: PR required, CI green, squash merge, linear history, no force pushes.
- Branch names: `type/short-description`, for example `feat/bm25-retriever`, `fix/sse-heartbeat`, `docs/adr-0004`, `chore/deps`.
- Commits follow Conventional Commits, enforced by commitlint: `type(scope): imperative summary` (max 72 chars). Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`. Scopes: `chat`, `retrieval`, `llm`, `guardrails`, `usage`, `config`, `corpus`, `evals`, `web`, `ci`. Breaking change: `feat(chat)!:` plus a `BREAKING CHANGE:` footer. The body explains why.
- Small PRs, one concern each, linked to a backlog item. PR description: what, why, how tested, screenshots for UI, contract impact (yes/no). Squash-merge title is the conventional commit.
- Do not commit generated build output, `node_modules`, coverage, or editor files. `corpus/chunks.json` and `manifest.json` are the exception (generated, committed, checked in CI by re-running `corpus:build` and diffing).
- Semantic versioning with tags `vX.Y.Z` and a `CHANGELOG.md` kept from commits.

## 5. Documentation

- Each repo README: what it is, architecture diagram, quick start (no key needed with `LLM_MODE=fake`), env vars, scripts, evals and how to read the report, licence and corpus attribution, security notes, link to the sibling repo.
- `docs/` holds copies of ARCHITECTURE, API-CONTRACT, and ADRs. Contract changes land in both repos in the same working day; the PR states which side is ahead.
- Licence: MIT for both repos; corpus under its upstream MIT licence with `NOTICE.md`.

## 6. Definition of done

A backlog item is done when all are true:

1. Behaviour matches the spec and `API-CONTRACT.md`; contract tests pass.
2. Unit tests (and e2e where user-visible) written and passing; coverage gate met; no flaky tests.
3. `lint`, `format:check`, `typecheck`, `build` pass locally and in CI; no warnings.
4. Retrieval eval thresholds pass (API); for prompt or guardrail changes, the fake-LLM pipeline tests and injection tests pass, and the optional generation eval was run once when a key was available (result noted in the PR).
5. Errors, timeouts, and empty/loading/refusal states handled; no unhandled promise rejections.
6. No secret, no personal data, no employer or client material in the diff; `.env.example` and README updated if configuration changed.
7. Docs and ADRs updated if a decision changed; new decisions get an ADR.
8. Accessibility checked for UI changes (keyboard, labels, live region, contrast).
9. PR reviewed (by the tech lead agent or the owner), squash-merged with a conventional title, branch deleted.
