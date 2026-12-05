# ADR-0002: Retrieval with in-memory BM25 (no embeddings)

Status: accepted - 2026-12-04

## Context
The assistant needs retrieval over a documentation corpus (NestJS docs subset, roughly 50 pages, about 600 chunks). The Claude API does not offer an embeddings endpoint, and the project deliberately uses a single AI provider (Claude). Adding a second vendor or a hosted vector database would add keys, cost, and failure modes for a small corpus. Retrieval also has to be testable in CI without any API key.

## Decision
- Lexical retrieval with Okapi BM25 (`k1 = 1.2`, `b = 0.75`) implemented in the API in TypeScript, about 150 lines, no runtime dependency.
- Index built at startup from the committed `corpus/chunks.json`; held in memory (a few MB).
- Tokenizer: lowercase, split on non-alphanumerics but keep identifiers useful for code docs (`useFactory` is indexed as `usefactory` plus its camelCase parts `use`, `factory`), drop a small English stop-word list, light suffix stemming (plural and `-ing`/`-ed`).
- Fields: chunk text plus heading path; heading path terms are repeated twice (heading boost).
- Returns top-K (default 6) with scores. `RETRIEVAL_MIN_SCORE` is a gate: below it, no model call and a fixed refusal (ADR-0004, ADR-0005). The value is calibrated from the retrieval eval (answerable vs unanswerable questions), not guessed.
- The retriever is behind an interface (`Retriever.search(query, k)`), so a hybrid or embedding retriever can replace it.
- Retrieval quality is measured with recall@K, MRR, and abstention accuracy on `evals/retrieval.jsonl`, enforced in CI.

## Consequences
- Positive: zero extra services, zero cost, deterministic, fast (sub-millisecond to few milliseconds), fully testable offline, easy to explain and debug (scores are inspectable).
- Negative: no semantic matching; paraphrases with no shared vocabulary can miss. Mitigations: heading boost, identifier splitting, and an eval set that includes paraphrased questions so the weakness is measured, not hidden.
- Does not scale to very large corpora in memory; at that point move to a persistent index.
- The documented upgrade path is hybrid retrieval (BM25 plus embeddings from a dedicated embedding provider, reciprocal rank fusion) if evals show recall below target; that would need a new ADR and a second provider.

## Alternatives rejected
- Embeddings from a second provider plus a vector store (pgvector, Pinecone): breaks the single-provider constraint, adds cost and a key, and is overkill for 600 chunks.
- Local embeddings (for example transformers.js with a small model): heavy install, slower cold start, non-deterministic across platforms, harder to run in CI; revisit only if BM25 recall is insufficient.
- Sending the whole corpus in the prompt (long context): high cost per request, weak citation precision, no retrieval to evaluate.
- Asking Claude to pick relevant pages from a table of contents: extra model call, latency, cost, and not evaluable without a key.
