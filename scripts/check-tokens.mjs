// Token stale-output check.
// Rebuilds tokens into a throwaway temp directory and compares each output
// byte-for-byte against the committed generated/ directory.
// Exit 1 if any generated file is stale or missing.
//
// Run with: npm run tokens:check

import { generate, DEFAULT_OUT, GENERATED_FILES } from './build-tokens.mjs';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), 'kanban-tokens-check-'));
  await generate(tmp);

  const problems = [];
  for (const file of GENERATED_FILES) {
    const committed = resolve(DEFAULT_OUT, file);
    const fresh = resolve(tmp, file);
    if (!existsSync(committed)) {
      problems.push(`MISSING committed generated file: ${file}`);
      continue;
    }
    const a = readFileSync(committed);
    const b = readFileSync(fresh);
    if (!a.equals(b)) {
      problems.push(`STALE generated file (differs from fresh build): ${file}`);
    }
  }

  if (problems.length > 0) {
    console.error('[tokens:check] FAILED — generated tokens are stale or missing:');
    for (const p of problems) console.error('  - ' + p);
    console.error('Run: npm run tokens');
    process.exit(1);
  }
  console.log('[tokens:check] OK —', GENERATED_FILES.length, 'generated files are up to date.');
}

main().catch((err) => {
  console.error('[tokens:check] ERROR');
  console.error(err);
  process.exit(1);
});
