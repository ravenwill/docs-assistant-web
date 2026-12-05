# ADR-0001: The BFF holds the Anthropic API key

Status: accepted - 2026-12-04

## Context
The Angular app runs in the user's browser; anything shipped to it (bundles, environment files, network calls) is public. The Claude API needs a secret key, charges per token, and has no per-user spending cap on our side. The repo is public, so a leaked key or an unprotected endpoint becomes real money quickly.

## Decision
- All Claude calls are made by the NestJS BFF. The key exists only as the `ANTHROPIC_API_KEY` environment variable of the API process (local `.env`, ignored by git; production secret store; GitHub repository secret for the optional generation eval).
- The browser talks only to `/api/*`. The web repo has no key, no Anthropic SDK dependency, and no direct calls to `api.anthropic.com`.
- The BFF is the policy point: input validation, rate limiting, daily budget cap, prompt assembly, guardrails, and usage/cost tracking all live there.
- Only `.env.example` (placeholder values) is committed. The key is never logged, never echoed in errors or `/api/health`, and redacted from logs. CI runs gitleaks; see `CONVENTIONS.md`.
- Strict CORS allow-list (`CORS_ORIGIN`), no wildcard.

## Consequences
- Positive: the key cannot leak through the front end; one place enforces cost and abuse controls; the model, prompt, and provider can change without touching the web app.
- Negative: one more service to deploy and operate; streaming has to be proxied (ADR-0003); the public endpoint still needs its own abuse protection since it has no user auth.
- A leaked key must be rotated in the Anthropic console; the runbook goes in `SECURITY.md`.

## Alternatives rejected
- Calling Claude directly from the browser with a key in the bundle: key is public. Rejected outright.
- A short-lived token minted by a server: still needs a server, adds complexity, and does not remove the need for rate limiting and prompt control.
- Serverless edge function only: acceptable operationally, but the BFF pattern in NestJS is what the project demonstrates, and retrieval needs the in-memory corpus index.
