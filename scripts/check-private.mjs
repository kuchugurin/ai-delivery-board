// Nothing personal goes public. Looks through every file git would publish (tracked, plus new ones that are not ignored)
// for things that must stay on this machine. Run it before a push: `npm run check:private`. CI runs it too.
//
// Your own words (names, private projects, clients) go into .private/patterns.txt, one regular expression per line. That
// file is ignored by git: a public list of what you hide would give it away. CI does not have it, so run this locally.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const BUILT_IN = [
  ['a home folder path', /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/home\/|\/Users\/)(?!<|you\b|user\b|name\b|runner\b)[\w.-]+/],
  ['an email address', /\b[\w.+-]+@(?!(?:[\w-]+\.)*(?:example|invalid|test)\b)(?!users\.noreply\.github\.com|github\.com|anthropic\.com|izs\.me)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i],
  ['a secret', /\b(?:sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[\w-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const FORBIDDEN_FILES = /^(?:\.private\/|\.cache\/|archive\/|board\/(?:usage\.json|activity\.jsonl)$|config\/(?:projects|economics|sign-in)\.json$|config\/\.|(?:.*\/)?\.env(?:\.|$))/;
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|woff2?|pdf)$/i;
/** The lock file is made of registry addresses and maintainers' notices, not of ours. */
const SKIP = new Set(['package-lock.json']);
const OWN = '.private/patterns.txt';
/**
 * Lines the owner has decided to publish although a private word is in them: this very line in this very file, by its SHA-256,
 * because the line itself here would be one more place with the word. `LICENSE` names the owner's site; both
 * READMEs tell a newcomer the address of this repository and name the author by the same site.
 */
const PUBLISHED = new Set([
  '4781bff5d5da410748e9cc2bbd377c024592034f5fd6cfbde3dc2122c1dd4f8d',
  '01f94f6d8840500dc6535d479ff24b0bc14342dd8ce57fbdf642906993f70bbc',
  '0df8b6f7f1bfabb9770a610529f151d079bdcb48e448bb12490f4e6dc7270ada',
  'c3b50b8076dc47b15976d82a4c343602c452f522d993a0f76b2b2ef2604169f6',
  'd44777ab2f043cb43564f18381af2ed50ab395dd06f1e781e4f5677fa92e6797',
]);
const published = (file, line) => PUBLISHED.has(createHash('sha256').update(`${file}\n${line.trimEnd()}`).digest('hex'));

const own = existsSync(OWN)
  ? readFileSync(OWN, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => ['a private word', new RegExp(l, 'iu')])
  : [];
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);

const found = [];
for (const file of files) {
  if (FORBIDDEN_FILES.test(file)) found.push(`${file}: this file must not be published`);
  for (const [what, rx] of own) if (rx.test(file)) found.push(`${file}: ${what} in the file name`);
  if (BINARY.test(file) || SKIP.has(file) || !existsSync(file)) continue;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    // The place is printed, the match is not: this output may end up in a public CI log.
    for (const [what, rx] of [...BUILT_IN, ...own]) if (rx.test(line) && !(what === 'a private word' && published(file, line))) found.push(`${file}:${i + 1}: ${what}`);
  });
}
console.log(`Checked ${files.length} files with ${BUILT_IN.length} built-in and ${own.length} own patterns${own.length ? '' : ` (${OWN} is missing: only general checks)`}.`);
if (found.length) {
  console.error(found.join('\n'));
  console.error(`\nStopped: ${found.length} places to look at.`);
  process.exitCode = 1;
}
