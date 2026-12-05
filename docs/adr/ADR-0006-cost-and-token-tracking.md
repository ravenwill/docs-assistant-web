# ADR-0006: Token and cost tracking

Status: accepted - 2026-12-04

## Context
LLM features have variable per-request cost. A public demo with a real key can be drained by abuse or by a prompt that grows. We want visibility per request, a hard ceiling per day, and evidence of cost awareness in the portfolio.

## Decision
- Source of truth for tokens: the `usage` object returned by the Anthropic API for each call (input, output, cache read, cache creation tokens). Never estimate tokens by character count for reporting.
- Price table: `pricing.json` in the API repo, `{ version, currency: "USD", models: { "<model>": { inputPerMTok, outputPerMTok, cacheReadPerMTok, cacheWritePerMTok } } }`, with `verifiedAt` and a link to the Anthropic pricing page. The developer fills the values from the official page at implementation time; this ADR does not hard-code prices. Unknown model gives `costUsd: null`.
- `cost = (input * inputPrice + output * outputPrice + cacheRead * cacheReadPrice + cacheCreation * cacheWritePrice) / 1_000_000`, rounded to 6 decimals, flagged `costEstimated: true` (not billing data).
- Reported to the client in the `usage` SSE event for every answered or refused request, and logged as structured fields (`requestId`, model, tokens, cost, latency, finish reason) without prompt content.
- Budget: `UsageTracker` accumulates estimated spend per UTC day in memory; at `DAILY_BUDGET_USD` new chat requests get 429 `budget_exceeded` with `Retry-After` to midnight UTC. In-flight requests finish. Restart resets the counter (documented limitation; persistent storage is future work).
- Cost levers: `CLAUDE_MAX_OUTPUT_TOKENS`, `RETRIEVAL_TOP_K`, `CHUNK_MAX_CHARS`, max 10 history messages of 2000 characters, the retrieval gate that skips the model for uncovered questions, and prompt caching on the static system prompt (cache tokens are tracked; the benefit is reported honestly even if small because retrieved documents vary).
- Eval runs report their own total cost and stop at `EVAL_MAX_USD`.
- The web app shows tokens and cost per answer, labelled estimated.

## Consequences
- Positive: per-request transparency; bounded worst-case daily spend; cheap refusals; a cost line the owner can discuss in interviews.
- Negative: prices go stale (mitigated by `verifiedAt` and a unit test that fails if `pricing.json` lacks the default model); in-memory budget is per instance and resets on restart; estimate can differ from the invoice.

## Alternatives rejected
- Rely on the Anthropic console only: no per-request visibility, no automatic ceiling.
- Estimate tokens with a local tokenizer: inaccurate for Claude models; the API already returns exact counts.
- Persist budget in a database: unnecessary dependency for a demo; noted as future work.
- Per-user quotas: no accounts in v1; per-IP rate limiting plus global daily cap is proportionate.
