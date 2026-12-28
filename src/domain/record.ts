// The task record: sections instead of a wall of text. An agent writes it in the file and a person reads it in the card
// panel, so the panel understands exactly what records are written with, and nothing more:
//   - a paragraph that starts with `**What it is.**` is a section heading with the text under it; `**How to check** · where`
//     is a heading as a whole, "where" included; `## How to check` is one too, because many agents write so;
//   - `1. do this` and the lines under it with an arrow `→ what you will see` are a scenario step;
//   - `- [x]` / `- [ ]` and `[x]` / `[ ]` at the start of a line are a checklist mark; `- ` is a list item;
//   - `**bold**` and `` `code` `` inside a line;
//   - a block between ``` lines is kept as is: the commit message is written that way (```commit), and the panel must
//     show the very text that goes into git.
// Everything else is text as written. The panel is not a second Markdown.

/**
 * A piece of a line: plain text, bold, code, an address, a task number or a path to a project file.
 * `task.project` is `null` for a number on this board (K-104), or the name of another project (t_shop_277 → "shop").
 */
export type RecordInline =
  | { readonly kind: 'text' | 'strong' | 'code' | 'link'; readonly text: string }
  | { readonly kind: 'task'; readonly text: string; readonly project: string | null; readonly id: string }
  | { readonly kind: 'file'; readonly text: string; readonly path: string };

export interface RecordStep {
  /** What to do. */
  readonly act: string;
  /** What you will see: the arrow lines under the step. */
  readonly see: readonly string[];
}

export type RecordBlock =
  /**
   * A section heading; `where` is what follows "·": where to check, set in normal case. `level`: how many "#" it was written with; without it, in bold, and then
   * `sign` is what it ends with: a full stop is that of a section, a colon may be that of a note.
   */
  | { readonly kind: 'heading'; readonly text: string; readonly where?: string; readonly level?: number; readonly sign?: '.' | ':' }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'steps'; readonly start: number; readonly items: readonly RecordStep[] }
  | { readonly kind: 'list'; readonly items: readonly string[] }
  | { readonly kind: 'checks'; readonly items: readonly { readonly done: boolean; readonly text: string }[] }
  /** A block between ``` lines: the text as is. */
  | { readonly kind: 'code'; readonly text: string };

const STEP = /^(\d+)\.\s+(.*)$/;
const CHECK = /^(?:-\s+)?\[( |x|X)\]\s+(.*)$/;
const BULLET = /^-\s+(.*)$/;
const LEAD = /^\*\*([^*]+?)\*\*\s*(.*)$/;
/** Not indented: under a step the same sign begins a comment of a command. */
const TITLE = /^(#{1,6})\s+(\S.*)$/;
const ARROW = /^→\s*/;
const FENCE = /^```[\w-]*\s*$/;

/** A paragraph that starts in bold: the bold part is the heading; what follows "·" belongs to it, the rest is section text. */
function leadOf(text: string): RecordBlock[] {
  const m = LEAD.exec(text);
  if (!m) return [{ kind: 'paragraph', text }];
  const said = m[1].trim();
  const rest = m[2].trim();
  const sign = said.endsWith(':') || rest.startsWith(':') ? ':' : said.endsWith('.') ? '.' : undefined;
  const head: RecordBlock = { kind: 'heading', text: said.replace(/[.:]$/, ''), ...(sign === undefined ? {} : { sign }) };
  if (rest === '') return [head];
  if (rest.startsWith('·')) return [{ ...head, where: rest.replace(/^·\s*/, '') }];
  const under = rest.replace(/^(?:[:\u2014]|-(?=\s))\s*/, '');
  return under === '' ? [head] : [head, { kind: 'paragraph', text: under }];
}

/** A line that is a heading as a whole: "## How to check · where". */
function titleOf(signs: string, line: string): RecordBlock {
  const [text = '', ...where] = line.replace(/\*\*|\s#+$/g, '').split(/\s·\s/);
  return { kind: 'heading', text: text.trim().replace(/[.:]$/, ''), ...(where.length > 0 ? { where: where.join(' · ').trim() } : {}), level: signs.length };
}

/** The last item of the block, continued by an indented line. */
function continued(open: Extract<RecordBlock, { kind: 'steps' | 'list' | 'checks' }>, line: string): RecordBlock {
  if (open.kind === 'steps') {
    const step = open.items[open.items.length - 1];
    const next = ARROW.test(line) ? { act: step.act, see: [...step.see, line.replace(ARROW, '')] } : { act: `${step.act} ${line}`, see: step.see };
    return { ...open, items: [...open.items.slice(0, -1), next] };
  }
  if (open.kind === 'list') return { ...open, items: [...open.items.slice(0, -1), `${open.items[open.items.length - 1]} ${line}`] };
  const item = open.items[open.items.length - 1];
  return { ...open, items: [...open.items.slice(0, -1), { ...item, text: `${item.text} ${line}` }] };
}

export function recordBlocks(text: string): RecordBlock[] {
  const out: RecordBlock[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (para.length > 0) out.push(...leadOf(para.join(' ')));
    para = [];
  };
  const last = () => out[out.length - 1];
  let fenced: string[] | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (fenced !== null) {
      if (line === '```') {
        out.push({ kind: 'code', text: fenced.join('\n') });
        fenced = null;
      } else {
        fenced.push(raw);
      }
      continue;
    }
    if (FENCE.test(line)) {
      flush();
      fenced = [];
      continue;
    }
    if (line === '') {
      flush();
      continue;
    }
    const title = TITLE.exec(raw.trimEnd());
    if (title) {
      flush();
      out.push(titleOf(title[1], title[2]));
      continue;
    }
    const open = para.length === 0 ? last() : undefined;
    // An indented line continues the step or item above it: with an arrow it is "what you will see", without one, more text. An arrow under a step belongs
    // to it without the indent too: one agent in ten writes it so.
    const indented = /^\s/.test(raw);
    if (open && ((indented && (open.kind === 'list' || open.kind === 'checks')) || (open.kind === 'steps' && (indented || ARROW.test(line))))) {
      out[out.length - 1] = continued(open, line);
      continue;
    }
    const step = STEP.exec(line);
    const check = CHECK.exec(line);
    const bullet = BULLET.exec(line);
    if (!step && !check && !bullet) {
      para.push(line);
      continue;
    }
    flush();
    const tail = last();
    if (step) {
      const item: RecordStep = { act: step[2], see: [] };
      if (tail?.kind === 'steps') out[out.length - 1] = { ...tail, items: [...tail.items, item] };
      else out.push({ kind: 'steps', start: Number(step[1]), items: [item] });
    } else if (check) {
      const item = { done: check[1] !== ' ', text: check[2] };
      if (tail?.kind === 'checks') out[out.length - 1] = { ...tail, items: [...tail.items, item] };
      else out.push({ kind: 'checks', items: [item] });
    } else if (bullet) {
      if (tail?.kind === 'list') out[out.length - 1] = { ...tail, items: [...tail.items, bullet[1]] };
      else out.push({ kind: 'list', items: [bullet[1]] });
    }
  }
  flush();
  // An unclosed block is still text as is: losing lines of a record is worse than showing them without a frame.
  if (fenced !== null) out.push({ kind: 'code', text: fenced.join('\n') });
  return out;
}

/**
 * An address in the record text is a link. Only `http://` and `https://`: any other scheme (`javascript:`, `file:`) stays
 * text. Punctuation at the end of the phrase is not part of the address.
 */
const WEB_ADDRESS = /https?:\/\/[^\s<>"'`]+/;
/** The same written as `[words](address)`. The address stays in sight, and the words before it, unless they are an address themselves. */
const NAMED_ADDRESS = /\[([^\][\n]+)\]\((https?:\/\/[^\s<>"'`()]+)\)/g;
const withoutNames = (text: string): string => text.replace(NAMED_ADDRESS, (_, words: string, address: string) => (WEB_ADDRESS.test(words) ? address : `${words} ${address}`));
const PUNCTUATION = '.,;:!?)';
/** Counted from the end: a pattern anchored there tries every bracket of a long row anew. */
function withoutPunctuation(address: string): string {
  let end = address.length;
  while (end > 0 && PUNCTUATION.includes(address[end - 1] ?? ' ')) end -= 1;
  return address.slice(0, end);
}

/**
 * A task number links to its card. `t_<project>_<N>` is card K-<N> (three digits or more: t_shop_89 is K-089) on that
 * project's board; `K-<N>` is on this board. The project name is its folder: lowercase Latin letters, digits, `_` and `-`
 * (t_web_shop_5, t_shop-admin_3).
 */
const TASK_REF = /\bt_([a-z][a-z0-9_-]*?)_(\d+)\b|\bK-(\d{2,})\b/;

/** The card id for a task number: t_shop_89 is K-089. */
export function cardIdOf(n: string): string {
  return `K-${n.padStart(3, '0')}`;
}

function withTasks(piece: string, text: (t: string) => void, out: RecordInline[]): void {
  // The same capture groups as for addresses: the whole match sits at odd places, its groups right after it.
  const parts = piece.split(new RegExp(`(${TASK_REF.source})`));
  const step = 1 + 3; // the whole match and three groups
  for (let i = 0; i < parts.length; i += 1 + step) {
    if (parts[i]) text(parts[i]);
    const whole = parts[i + 1];
    if (whole === undefined) break;
    const [project, n, own] = [parts[i + 2], parts[i + 3], parts[i + 4]];
    out.push(
      own !== undefined
        ? { kind: 'task', text: whole, project: null, id: cardIdOf(own) }
        : { kind: 'task', text: whole, project: project ?? null, id: cardIdOf(n ?? '') },
    );
  }
}

/**
 * A path to a project file in `code` is a link to the file: relative, with at least one slash and an extension; a `:line`
 * tail is not part of the path. A space, an absolute path or `..` makes no link: that is a command or a path outside the
 * project. Whether the file may be opened is decided by the board server, not here.
 */
const PROJECT_FILE = /^(?![\\/])(?![A-Za-z]:)((?:[^\s\\/:*?"<>|]+[\\/])+[^\s\\/:*?"<>|]*\.[A-Za-z0-9]{1,8})(?::\d+(?::\d+)?)?$/;

export function projectFileOf(code: string): string | null {
  const m = PROJECT_FILE.exec(code);
  if (!m) return null;
  const path = (m[1] ?? '').replace(/\\/g, '/');
  return path.split('/').some((s) => s === '..' || s === '.') ? null : path;
}

function withLinks(part: string): RecordInline[] {
  const out: RecordInline[] = [];
  const text = (t: string) => {
    const last = out[out.length - 1];
    if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + t };
    else out.push({ kind: 'text', text: t });
  };
  // split with a capture group: addresses sit at odd places, the text between them at even ones.
  withoutNames(part).split(new RegExp(`(${WEB_ADDRESS.source})`)).forEach((piece, i) => {
    if (piece === '') return;
    if (i % 2 === 0) {
      withTasks(piece, text, out);
      return;
    }
    const address = withoutPunctuation(piece);
    out.push({ kind: 'link', text: address });
    if (address !== piece) text(piece.slice(address.length));
  });
  return out;
}

export function recordInline(text: string): RecordInline[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter((part) => part !== '')
    .flatMap((part): RecordInline[] => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return [{ kind: 'strong', text: part.slice(2, -2) }];
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        const code = part.slice(1, -1);
        const path = projectFileOf(code);
        return [path === null ? { kind: 'code', text: code } : { kind: 'file', text: code, path }];
      }
      return withLinks(part);
    });
}

type Heading = Extract<RecordBlock, { kind: 'heading' }>;
/** The section headings that say where to check the work, in both languages a record may be written in. */
const CHECK_NAME = /^(?:how to check(?! out\b)|как проверить)(?![\p{L}\p{N}])/iu;
const isCheckHeading = (block: RecordBlock): block is Heading => block.kind === 'heading' && CHECK_NAME.test(block.text);
/** What such a heading says besides its name, however it is joined to it: a page, a place, the person to sign in as. */
export function whereOf(heading: Heading): string {
  const tail = heading.text.replace(CHECK_NAME, '').trim();
  const words = /^\([^()]*\)$/.test(tail) ? tail.slice(1, -1) : tail.replace(/^[:.,\u2013\u2014-]\s*/, '');
  return [words.trim(), heading.where ?? ''].filter((x) => x !== '').join(' · ');
}

export interface CheckPart {
  readonly how: readonly RecordBlock[];
  readonly rest: readonly RecordBlock[];
}
/** A line in bold is a smaller heading than any with "#". */
const levelOf = (h: Heading): number => h.level ?? 7;
/** `**What is done.**` or `**How to check** · where`: written as a section and nothing else. */
const isSection = (h: Heading): boolean => h.sign === '.' || (h.level === undefined && h.where !== undefined);
/**
 * The record in two parts: how to check the work, which is read first when it waits for acceptance, and all the rest. A section goes on to the next
 * heading that is not smaller than its own, or to the message of the commit: that one stands at the end of a record without a heading of its own.
 * `**On a phone:**` with numbered steps under it goes on with the steps above, unless the section has a colon too. `**What is done.**` begins a section also
 * after `## How to check`, unless that one is divided so from its first line on.
 */
export function checkPartOf(record: string | null): CheckPart {
  const how: RecordBlock[] = [];
  const rest: RecordBlock[] = [];
  const message = commitMessageOf(record);
  /** The heading of the section; `null`: outside of it. */
  let section: Heading | null = null;
  let divided = false;
  const blocks = record ? recordBlocks(record) : [];
  for (const [i, block] of blocks.entries()) {
    if (block.kind === 'heading') {
      if (section !== null && how[how.length - 1] === section && isSection(block)) divided = true;
      const more = block.sign === ':' && section?.sign !== ':' && blocks[i + 1]?.kind === 'steps';
      const ends = section === null || (levelOf(block) <= levelOf(section) && !more) || (isSection(block) && !divided);
      if (ends) [section, divided] = [isCheckHeading(block) ? block : null, false];
    } else if (block.kind === 'code' && block.text.trim() === message) section = null;
    (section === null ? rest : how).push(block);
  }
  return { how, rest };
}

/** Where to look, when it is said in words. An address alone is what the button is for. */
export const hasWords = (where: string): boolean => recordInline(where).some((part) => part.kind !== 'link' && /[\p{L}\p{N}]/u.test(part.text));
/**
 * The section says what to do. An address alone, or a heading and nothing under it, does not; and a few words do not when the numbered steps stand somewhere
 * else in the record: then they are looked for there.
 */
export const saysHow = ({ how, rest }: CheckPart): boolean =>
  how.some((b) => b.kind === 'steps' || b.kind === 'list' || b.kind === 'checks') || (how.some((b) => b.kind !== 'heading' || hasWords(whereOf(b))) && !rest.some((b) => b.kind === 'steps'));

/** Lines that a text takes in the card window next to a button. An estimate: the browser counts better, and only after it has drawn them. */
const linesOf = (text: string): number => Math.max(1, Math.ceil(text.length / 75));
/** The same for every step, item or paragraph of a block. */
function linesIn(block: RecordBlock): number[] {
  switch (block.kind) {
    case 'steps':
      return block.items.map((x) => [x.act, ...x.see].reduce((n, text) => n + linesOf(text), 0));
    case 'list':
      return block.items.map(linesOf);
    case 'checks':
      return block.items.map((x) => linesOf(x.text));
    case 'code':
      return [block.text.split('\n').length];
    default:
      return [linesOf(block.text)];
  }
}

/**
 * The beginning of a long section, about `most` lines of it, cut between two steps. `left`: how many steps or paragraphs are not shown. A couple of
 * lines more are shown as well: they take no more room than the button that would hide them.
 */
export function beginningOf(blocks: readonly RecordBlock[], most: number): { readonly shown: RecordBlock[]; readonly left: number } {
  const rows = blocks.flatMap((block, of) => linesIn(block).map((lines) => ({ of, lines, heading: block.kind === 'heading' })));
  if (rows.reduce((sum, r) => sum + r.lines, 0) <= most + 2) return { shown: [...blocks], left: 0 };
  let used = 0;
  let steps = 0;
  let cut = 0;
  for (const [i, r] of rows.entries()) {
    used += r.lines;
    if (steps > 0 && used > most) break;
    // A heading is shown only with something under it.
    if (r.heading) continue;
    steps += 1;
    cut = i + 1;
  }
  const taken = (of: number) => rows.slice(0, cut).filter((r) => r.of === of).length;
  const shown = blocks.flatMap((block, i): RecordBlock[] => (taken(i) === 0 ? [] : 'items' in block ? [{ ...block, items: block.items.slice(0, taken(i)) } as RecordBlock] : [block]));
  return { shown, left: rows.slice(cut).filter((r) => !r.heading).length };
}

/**
 * Every address where the change can be seen, for the card on the board. In order, without repeats: the "where" of each
 * "How to check" (a record about several screens has one section per screen), then the addresses in the card's `next` and
 * `state`, where an agent writes them when it hands the work over. An address elsewhere in the record is not one to check.
 */
export function checkAddressesOf(card: { readonly record: string | null; readonly next?: string; readonly state?: string }): string[] {
  const found: string[] = [];
  const add = (text: string | undefined) => {
    if (!text) return;
    for (const part of recordInline(text)) if (part.kind === 'link' && !found.includes(part.text)) found.push(part.text);
  };
  for (const block of card.record ? recordBlocks(card.record) : []) if (isCheckHeading(block)) add(whereOf(block));
  add(card.next);
  add(card.state);
  return found;
}

/** The commit message of the record: the last ```commit block; `null` when there is none or it is empty. */
export function commitMessageOf(text: string | null): string | null {
  if (text === null) return null;
  let last: string | null = null;
  for (const m of text.matchAll(/^```commit[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm)) last = (m[1] ?? '').trim();
  return last === '' ? null : last;
}

/** About one row of the card window: what is shorter is read at one look and needs no list. */
const ONE_LOOK = 80;
/** A full stop after these ends no sentence: an initial, "т. е.", the number of a step. */
const NO_END = /(?:^|[\s("])(?:\p{L}{1,2}|\d{1,2})$/u;

/**
 * A long line about the work, such as `state` or `next`, as separate points: agents write several facts into it, one after another.
 * The words stay as they are. What stands in brackets or quotes is not taken apart.
 */
export function points(text: string): string[] {
  const line = text.trim().replace(/\s+/g, ' ');
  if (line.length <= ONE_LOOK) return [line];
  const count = (c: string) => line.split(c).length - 1;
  // A bracket or a quote somebody forgot to close must not glue the rest together.
  const brackets = count('(') === count(')');
  const quotes = count('"') % 2 === 0;
  const out: string[] = [];
  let from = 0;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quotes) quoted = !quoted;
    if (c === '(' && brackets) depth++;
    if (c === ')' && brackets) depth--;
    if (quoted || depth > 0 || line[i + 1] !== ' ') continue;
    // The stop of a sentence that ends with a quote stands before the closing quote or after it.
    const stop = c === '.' || c === '!' || c === '?' || (c === '"' && /[.!?]/.test(line[i - 1] ?? ''));
    const sentence = stop && /^ ["(]?\p{Lu}/u.test(line.slice(i + 1)) && !(c === '.' && NO_END.test(line.slice(from, i)));
    if (c !== ';' && !sentence) continue;
    out.push(line.slice(from, c === ';' ? i : i + 1));
    from = i + 2;
  }
  out.push(line.slice(from));
  const said = out.map((p) => p.trim()).filter((p) => p !== '');
  return said.length < 2 ? [line] : said.map((p) => p.replace(/(?<!\.)[.;]$/, ''));
}
