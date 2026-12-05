// Contract check for the web repo (BACKLOG M4-6, web side).
//
// 1. Always: every fixture in contract-fixtures/ must follow the structural rules of
//    API-CONTRACT.md section 5 (event order, single-line JSON data, terminal events).
// 2. When a copy of API-CONTRACT.md is available (CONTRACT_FILE, or ../planning/API-CONTRACT.md,
//    or docs/API-CONTRACT.md), the four canonical fixtures must equal the examples in it.
//
// Usage: node scripts/check-contract-fixtures.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const fixturesDir = path.resolve('contract-fixtures');
const problems = [];
const fail = (message) => problems.push(message);

const SEQUENCES = {
  answer: /^meta (delta )+(citation )*usage done$/,
  refusal: /^meta delta usage done$/,
  failure: /^(meta )?(delta )*error$/,
};

function parseEvents(text, file) {
  const events = [];
  for (const block of text.split(/\n\n+/)) {
    if (block.trim() === '') continue;
    const lines = block.split('\n');
    const eventLine = lines[0];
    const dataLines = lines.slice(1);
    if (!eventLine?.startsWith('event: '))
      fail(`${file}: block does not start with "event: ": ${block.slice(0, 40)}`);
    if (dataLines.length !== 1 || !dataLines[0].startsWith('data: ')) {
      fail(`${file}: each event needs exactly one "data:" line`);
      continue;
    }
    try {
      events.push({ name: eventLine.slice(7), data: JSON.parse(dataLines[0].slice(6)) });
    } catch {
      fail(`${file}: data is not valid JSON for event ${eventLine}`);
    }
  }
  return events;
}

function checkStream(file) {
  const events = parseEvents(readFileSync(path.join(fixturesDir, file), 'utf8'), file);
  const names = events.map((e) => e.name).join(' ');
  const done = events.find((e) => e.name === 'done');
  const expected =
    done?.data.finishReason === 'refused'
      ? SEQUENCES.refusal
      : events.at(-1)?.name === 'error'
        ? SEQUENCES.failure
        : SEQUENCES.answer;
  if (!expected.test(names))
    fail(`${file}: event order "${names}" breaks API-CONTRACT.md section 5.3`);

  const sourceIndexes = new Set(
    events.find((e) => e.name === 'meta')?.data.retrieval?.sources.map((s) => s.index),
  );
  for (const citation of events.filter((e) => e.name === 'citation')) {
    if (!sourceIndexes.has(citation.data.index))
      fail(`${file}: citation ${citation.data.index} is not in meta.retrieval.sources`);
  }
  if (done?.data.finishReason === 'refused' && events.some((e) => e.name === 'citation')) {
    fail(`${file}: a refusal must not carry citation events`);
  }
}

function checkErrorEnvelope(file) {
  const body = JSON.parse(readFileSync(path.join(fixturesDir, file), 'utf8'));
  const error = body.error;
  for (const key of ['code', 'message', 'requestId']) {
    if (typeof error?.[key] !== 'string') fail(`${file}: error.${key} must be a string`);
  }
  if (typeof error?.retryable !== 'boolean') fail(`${file}: error.retryable must be a boolean`);
}

const all = [];
for (const entry of readdirSync(fixturesDir, { recursive: true })) {
  const name = String(entry).replaceAll('\\', '/');
  if (name.endsWith('.sse')) {
    checkStream(name);
    all.push(name);
  } else if (name.endsWith('.json')) {
    checkErrorEnvelope(name);
    all.push(name);
  }
}

const candidates = [
  process.env.CONTRACT_FILE,
  '../planning/API-CONTRACT.md',
  'docs/API-CONTRACT.md',
].filter(Boolean);
const contractPath = candidates.find((candidate) => existsSync(candidate));
let compared = 0;
if (contractPath) {
  const contract = readFileSync(contractPath, 'utf8');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  for (const name of ['answer.sse', 'refusal.sse', 'error.sse', 'rate-limited.json']) {
    const match = new RegExp(
      '`' + name.replace('.', '\\.') + '`[^\\n]*:\\s*```[a-z]*\\n([\\s\\S]*?)```',
    ).exec(contract);
    if (!match) {
      fail(`${name}: example not found in ${contractPath}`);
      continue;
    }
    const local = readFileSync(path.join(fixturesDir, name), 'utf8');
    if (squash(match[1]) !== squash(local))
      fail(`${name}: differs from the example in ${contractPath}`);
    compared++;
  }
}

if (problems.length > 0) {
  console.error('Contract fixture check FAILED:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `Contract fixture check passed: ${all.length} fixtures valid` +
    (contractPath
      ? `, ${compared} canonical examples match ${contractPath}.`
      : ' (no API-CONTRACT.md copy found, content comparison skipped).'),
);
