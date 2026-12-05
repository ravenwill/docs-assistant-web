// Fails if the built web app contains anything that looks like a credential or a direct model
// provider reference (AC-7.1). Scans every text file under the build output, source maps included.
// Usage: node scripts/scan-bundle.mjs [directory]   (default: dist/docs-assistant-web/browser)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'dist/docs-assistant-web/browser');

const PATTERNS = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{8,}/],
  ['OpenAI-style secret key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['Anthropic API host', /api\.anthropic\.com/i],
  ['x-api-key header', /x-api-key/i],
  ['anthropic-version header', /anthropic-version/i],
  ['ANTHROPIC_API_KEY name', /ANTHROPIC_API_KEY/],
  ['Anthropic SDK reference', /@anthropic-ai\//],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Bearer token literal', /Bearer\s+[A-Za-z0-9._-]{24,}/],
  [
    'Hard-coded credential assignment',
    /\b(?:api[_-]?key|secret|password|access[_-]?token)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{20,}["']/i,
  ],
];

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.map',
  '.json',
  '.txt',
  '.svg',
  '.webmanifest',
]);

function* walk(directory) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else if (TEXT_EXTENSIONS.has(path.extname(full).toLowerCase())) {
      yield full;
    }
  }
}

let files = 0;
const findings = [];
try {
  statSync(root);
} catch {
  console.error(`Build output not found: ${root}. Run "npm run build" first.`);
  process.exit(2);
}

for (const file of walk(root)) {
  files++;
  const content = readFileSync(file, 'utf8');
  for (const [label, pattern] of PATTERNS) {
    if (pattern.test(content)) {
      // Report where, never what: the match itself could be a real secret.
      findings.push(`${path.relative(root, file)}: ${label}`);
    }
  }
}

if (findings.length > 0) {
  console.error(`Bundle scan FAILED (${findings.length} finding(s) in ${files} files):`);
  for (const finding of findings) console.error(`  - ${finding}`);
  process.exit(1);
}
console.log(
  `Bundle scan passed: ${files} files, ${PATTERNS.length} patterns, no secrets or provider references.`,
);
