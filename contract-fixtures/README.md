# Contract fixtures

Canonical examples copied from `API-CONTRACT.md` section 5.5 (`answer.sse`, `refusal.sse`, `error.sse`,
`rate-limited.json`). Do not edit these four files by hand; change the contract first.

Files under `extra/` are web-only variants derived from the contract rules (a `model_declined`
refusal, a truncated answer, an answer with an out-of-range marker, a `budget_exceeded` response).
They follow the same schemas and exist to exercise client behaviour the canonical examples do not
cover.
