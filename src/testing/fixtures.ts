// Test-only: contract fixtures imported as text (the e2e mock server serves the same files).
import answer from '../../contract-fixtures/answer.sse?raw';
import error from '../../contract-fixtures/error.sse?raw';
import badMarker from '../../contract-fixtures/extra/bad-marker.sse?raw';
import budgetExceededJson from '../../contract-fixtures/extra/budget-exceeded.json';
import refusalDeclined from '../../contract-fixtures/extra/refusal-declined.sse?raw';
import truncated from '../../contract-fixtures/extra/truncated.sse?raw';
import rateLimitedJson from '../../contract-fixtures/rate-limited.json';
import refusal from '../../contract-fixtures/refusal.sse?raw';

export const FIXTURES = {
  answer,
  refusal,
  error,
  rateLimited: JSON.stringify(rateLimitedJson),
  budgetExceeded: JSON.stringify(budgetExceededJson),
  refusalDeclined,
  truncated,
  badMarker,
} as const;
