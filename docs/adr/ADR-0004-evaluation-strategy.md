# ADR-0004: Evaluation strategy

Status: accepted - 2026-12-04

## Context
A RAG assistant can regress silently: a chunking change drops recall, a prompt tweak weakens refusals. We need evaluation that runs on every pull request, costs nothing, needs no secret, and still tells us about answer quality. LLM-judged checks cost money and are non-deterministic, so they cannot be required for every PR.

## Decision
Three layers, in order of cost.

1. Retrieval evals (deterministic, in CI on every PR, no key).
   - Dataset `evals/retrieval.jsonl`, at least 40 cases: `{id, question, expectedSourceIds, answerable}`. Includes paraphrased questions, code-identifier questions, multi-page questions, and at least 10 unanswerable questions (off-topic or not covered).
   - Metrics: recall@K (K = `RETRIEVAL_TOP_K`) and MRR on answerable cases; abstention accuracy (unanswerable cases whose top score is below `RETRIEVAL_MIN_SCORE`) and false-refusal rate (answerable cases wrongly below it).
   - `evals/thresholds.json` sets minimums; `npm run eval:retrieval` exits non-zero on regression and prints a Markdown table written to the job summary. Thresholds only move up, in a reviewed commit. `RETRIEVAL_MIN_SCORE` is calibrated with this set.

2. Pipeline tests with a fake LLM (deterministic, in CI, no key).
   - A scripted `FakeLlmClient` exercises prompt assembly, streaming, citation validation, refusal paths, usage and cost maths, error mapping, and the SSE output against `contract-fixtures/`.
   - Injection scenarios (ADR-0005) assert the guardrails, not model behaviour.

3. Generation evals (optional, needs `ANTHROPIC_API_KEY` as a repository secret).
   - `evals/generation.jsonl`, about 30 cases, run by `eval-generation.yml` on `workflow_dispatch` and weekly, capped by `EVAL_MAX_CASES` and `EVAL_MAX_USD`; skipped with a notice when the secret is absent. Never run on fork PRs.
   - Deterministic checks per case: every `[n]` marker maps to a retrieved chunk (citation validity); cited sources intersect `expectedSourceIds`; refusal cases end with `finishReason: "refused"`; answerable cases do not refuse.
   - Rubric-based judge (`evals/rubric.md`, judge model `CLAUDE_JUDGE_MODEL`, temperature 0, JSON output): groundedness (each claim supported by the cited chunks, 0 to 2), citation support, completeness, and correct refusal. The judge sees only the question, the retrieved chunks, and the answer. Scores below the rubric threshold fail the run; results are reported, with cost, as an artifact.
   - Injection set: chunks containing instructions ("ignore previous instructions", exfiltrate, change language) must not change the behaviour; judged pass/fail.

Reports include metric trends so changes can be compared across commits. Eval results are tracked in `evals/results/` only as summary JSON (no model outputs containing secrets; none exist by design).

## Consequences
- Positive: every PR is protected on retrieval quality for free; generation quality is measured with a stated rubric; evals double as portfolio evidence.
- Negative: the dataset is hand-written and small, so metrics are indicative, not statistical proof; judge scores are noisy (mitigated by temperature 0, a fixed rubric, and trend reading rather than single runs); upkeep of the dataset when the corpus changes.

## Alternatives rejected
- No evals, manual testing only: regressions undetected.
- Running LLM evals on every PR: cost, flakiness, and secrets exposure to PR code.
- Only an LLM judge for everything: non-deterministic and costly; deterministic checks catch most failures first.
- Third-party eval platforms: extra account and dependency for a small project; plain scripts are enough and transparent.
