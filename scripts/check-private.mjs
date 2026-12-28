// Nothing personal goes public. Looks through every file git would publish (tracked, plus new ones that are not ignored)
// for things that must stay on this machine. Run it before a push: `npm run check:private`. CI runs it too.
//
// Your own words (names, private projects, clients) go into .private/patterns.txt, one regular expression per line. That
// file is ignored by git: a public list of what you hide would give it away. CI does not have it, so run this locally.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { xlsxLines } from './xlsx-text.mjs';

const BUILT_IN = [
  ['a home folder path', /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/home\/|\/Users\/)(?!<|you\b|user\b|name\b|runner\b)[\w.-]+/],
  ['an email address', /\b[\w.+-]+@(?!(?:[\w-]+\.)*(?:example|invalid|test)\b)(?!users\.noreply\.github\.com|github\.com|anthropic\.com|izs\.me)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i],
  ['a secret', /\b(?:sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[\w-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const FORBIDDEN_FILES = /^(?:\.private\/|\.cache\/|archive\/|data\/|board\/(?:usage\.json|activity\.jsonl)$|config\/(?:projects|economics|sign-in|costs|gateway)\.json$|config\/\.|(?:.*\/)?\.env(?:\.|$))/;
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|woff2?|pdf)$/i;
/** The lock file is made of registry addresses and maintainers' notices, not of ours. */
const SKIP = new Set(['package-lock.json']);
const OWN = '.private/patterns.txt';
/**
 * Lines the owner has decided to publish although a private word is in them: this very line in this very file, by its SHA-256,
 * because the line itself here would be one more place with the word. `LICENSE` names the owner's site; both
 * READMEs tell a newcomer the address of this repository and name the author by the same site; so do the Excel templates. The
 * Russian README also links the author's article there. `package.json` names the repository: npm builds the links of its page from it.
 * `Guide.tsx` leads from the board to the full guide, which is only in this repository.
 */
const PUBLISHED = new Set([
  '259892c76ace262ca267c22772134b3aa288c3b4658ddae648289eb0f225509d',
  '01f94f6d8840500dc6535d479ff24b0bc14342dd8ce57fbdf642906993f70bbc',
  '0df8b6f7f1bfabb9770a610529f151d079bdcb48e448bb12490f4e6dc7270ada',
  'c3b50b8076dc47b15976d82a4c343602c452f522d993a0f76b2b2ef2604169f6',
  'd44777ab2f043cb43564f18381af2ed50ab395dd06f1e781e4f5677fa92e6797',
  '85fd347dbd9bb475b2ce830f54c668052f80eb46a404bb9bffcae612359f2009',
  '980c483c8ad7f7945083faa09e6dd412f2f15ff682ad4943c1597818acacae81',
  '8c3528d3fa2ee844e15f3143183177b64e66308d3eb10225a6ce3b0b2bf0398b',
  'c316483cec38abc92c88250916e833ef23ad092fbffa1b9fe239ca0fed51f21b',
  '86cf490f8cbdb3c275bf3e90fb1f43a5e09ece9c230af05f3cdc8487b7297a76',
  'f498a29c76d6abdae03837830a233ab8bcffc2d91f8d2d47c57f5edfdc27154b',
  '4eb479398008e53707a20336a2383a4388ff0f262c6eecd07bf86000f3aec2ca',
  'efc321768622cacf26db4e2556a2a64947e6591dbf6da7c59ad1017f33ea5827',
  '321c522eeacc70b6d776bcfc9d3fea71b451c5cc3e1d0364e55b51e9068ecc2b',
  '46f5f5207b7a635ddb5a520f437fe5c36a6b7a211e172341215d22422690f120',
  '43a2b6fe7389cc5116c466ebb3dba97cdd056f3f9b22430545ca25f0ffb5fefa',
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
  const lines = file.endsWith('.xlsx') ? xlsxLines(file) : readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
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
