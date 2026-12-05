// Tiny mock of the Docs Assistant API, written from API-CONTRACT.md and replaying contract-fixtures/.
// Used by `npm run start:mock` (manual runs without the real API) and by the Playwright e2e tests.
// Stateless: every request is answered from the fixtures alone.
//
// The scenario is picked from the last user message:
//   (default)   answer.sse             "ratelimit"  429 rate_limited, Retry-After: 3
//   "france"    refusal.sse            "budget"     429 budget_exceeded
//   "declined"  model_declined refusal "invalid"    400 invalid_request
//   "timeout"   error.sse              "drop"       connection cut mid-answer
//   "truncated" truncated answer       "marker"     answer with an unresolved [4] marker
//   "slow"      answer, 600 ms/event   "xss"        hostile Markdown/HTML in the answer
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'contract-fixtures',
);
const port = Number(process.env['MOCK_API_PORT'] ?? 3000);
const allowedOrigins = new Set(['http://localhost:4200', 'http://127.0.0.1:4200']);

const fixture = (name) => readFileSync(path.join(fixturesDir, name), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const eventsOf = (text) =>
  text
    .split('\n\n')
    .filter((block) => block.trim() !== '')
    .map((block) => `${block}\n\n`);

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, X-Request-Id',
    'Access-Control-Expose-Headers':
      'X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (origin && allowedOrigins.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function sendJson(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function envelope(code, message, retryable) {
  return { error: { code, message, requestId: '0f4e8a7c-2b61-4c0e-9a3d-52b3c8d1f333', retryable } };
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });
}

function validate(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const keys = Object.keys(parsed ?? {});
  const messages = parsed?.messages;
  if (
    keys.length !== 1 ||
    !Array.isArray(messages) ||
    messages.length < 1 ||
    messages.length > 10
  ) {
    return null;
  }
  const valid = messages.every(
    (m) =>
      (m?.role === 'user' || m?.role === 'assistant') &&
      typeof m.content === 'string' &&
      m.content.trim().length >= 1 &&
      m.content.length <= 2000,
  );
  return valid && messages.at(-1).role === 'user' ? messages : null;
}

const xssAnswer = [
  'event: meta\ndata: {"requestId":"9a1b2c3d-0000-4000-8000-000000000001","model":"claude-sonnet-5-5","retrieval":{"query":"xss","topK":6,"retrievalMs":1,"topScore":9,"minScore":4,"sources":[]}}\n\n',
  `event: delta\ndata: ${JSON.stringify({
    text: 'Hostile output: <img src=x onerror="window.__pwned=1"> <script>window.__pwned=1</script> [click](javascript:window.__pwned=1) [plain](http://example.test) [ok](https://docs.nestjs.com/guards)',
  })}\n\n`,
  'event: usage\ndata: {"model":"claude-sonnet-5-5","inputTokens":10,"outputTokens":10,"cacheReadTokens":0,"cacheCreationTokens":0,"costUsd":0.0001,"costEstimated":true,"pricingVersion":"2026-12-04","latencyMs":50,"timeToFirstTokenMs":10}\n\n',
  'event: done\ndata: {"requestId":"9a1b2c3d-0000-4000-8000-000000000001","finishReason":"answered","refusalReason":null,"citedSourceIds":[]}\n\n',
];

function pickScenario(question) {
  const q = question.toLowerCase();
  if (q.includes('ratelimit'))
    return {
      kind: 'http',
      status: 429,
      body: fixture('rate-limited.json'),
      headers: {
        'Retry-After': '3',
        'RateLimit-Limit': '10',
        'RateLimit-Remaining': '0',
        'RateLimit-Reset': '3',
      },
    };
  if (q.includes('budget'))
    return {
      kind: 'http',
      status: 429,
      body: fixture('extra/budget-exceeded.json'),
      headers: { 'Retry-After': '3600' },
    };
  if (q.includes('invalid'))
    return {
      kind: 'http',
      status: 400,
      body: JSON.stringify(
        envelope('invalid_request', 'messages[0].content is not accepted.', false),
      ),
      headers: {},
    };
  if (q.includes('france')) return { kind: 'sse', events: eventsOf(fixture('refusal.sse')) };
  if (q.includes('declined'))
    return { kind: 'sse', events: eventsOf(fixture('extra/refusal-declined.sse')) };
  if (q.includes('timeout')) return { kind: 'sse', events: eventsOf(fixture('error.sse')) };
  if (q.includes('truncated'))
    return { kind: 'sse', events: eventsOf(fixture('extra/truncated.sse')) };
  if (q.includes('marker'))
    return { kind: 'sse', events: eventsOf(fixture('extra/bad-marker.sse')) };
  if (q.includes('xss')) return { kind: 'sse', events: xssAnswer };
  if (q.includes('drop'))
    return { kind: 'sse', events: eventsOf(fixture('answer.sse')).slice(0, 3), drop: true };
  if (q.includes('slow'))
    return { kind: 'sse', events: eventsOf(fixture('answer.sse')), delay: 600 };
  return { kind: 'sse', events: eventsOf(fixture('answer.sse')) };
}

async function streamScenario(req, res, scenario) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Request-Id': '7b0f6f0e-6d2f-4c77-9d0b-3a1d2f6e8c11',
    'RateLimit-Limit': '10',
    'RateLimit-Remaining': '9',
    'RateLimit-Reset': '42',
  });
  res.write(': keep-alive\n\n');
  const delay = scenario.delay ?? 120;
  for (const event of scenario.events) {
    if (res.destroyed) return;
    // Split every event in two writes to exercise chunk boundaries inside events and markers.
    const cut = Math.floor(event.length / 2);
    res.write(event.slice(0, cut));
    await sleep(Math.min(delay, 40));
    res.write(event.slice(cut));
    await sleep(delay);
  }
  if (scenario.drop) {
    req.socket.destroy();
    return;
  }
  res.end();
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const cors = corsHeaders(req.headers.origin);
  for (const [name, value] of Object.entries(cors)) res.setHeader(name, value);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, 200, {
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: 1,
      model: 'claude-sonnet-5-5',
      llmMode: 'fake',
      corpus: {
        name: 'nestjs-docs',
        documents: 3,
        chunks: 30,
        builtAt: '2026-12-04T12:00:00.000Z',
      },
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/sources') {
    sendJson(res, 200, {
      corpus: {
        name: 'nestjs-docs',
        title: 'NestJS documentation (subset)',
        license: 'MIT',
        licenseUrl: 'https://github.com/nestjs/docs.nestjs.com/blob/master/LICENSE',
        attribution:
          'Copyright (c) Kamil Mysliwiec and the NestJS contributors. Documentation source from github.com/nestjs/docs.nestjs.com, used under the MIT License. This project is not affiliated with or endorsed by NestJS.',
        upstreamUrl: 'https://github.com/nestjs/docs.nestjs.com',
        upstreamCommit: '0000000000000000000000000000000000000000',
        builtAt: '2026-12-04T12:00:00.000Z',
      },
      sources: [
        {
          id: 'fundamentals/custom-providers',
          title: 'Custom providers',
          url: 'https://docs.nestjs.com/fundamentals/custom-providers',
          chunkCount: 14,
        },
        { id: 'guards', title: 'Guards', url: 'https://docs.nestjs.com/guards', chunkCount: 9 },
        { id: 'pipes', title: 'Pipes', url: 'https://docs.nestjs.com/pipes', chunkCount: 11 },
      ],
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const raw = await readBody(req);
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) {
      sendJson(res, 415, envelope('unsupported_media_type', 'Send application/json.', false));
      return;
    }
    const messages = validate(raw);
    if (!messages) {
      sendJson(res, 400, envelope('invalid_request', 'The request body is not valid.', false));
      return;
    }
    const scenario = pickScenario(messages.at(-1).content);
    if (scenario.kind === 'http') {
      sendJson(res, scenario.status, scenario.body, scenario.headers);
      return;
    }
    await streamScenario(req, res, scenario);
    return;
  }
  sendJson(res, 404, envelope('not_found', 'Route not found.', false));
});

server.listen(port, () => {
  console.log(`Mock Docs Assistant API listening on http://localhost:${port}`);
});
