// Reads a workbook of Excel without packages: a zip of XML files (ECMA-376). Only what a table of tasks needs: the text of the cells, dates as days,
// which cells are counted by a formula, and which rows are folded under another. The file is read in the browser and goes nowhere.
import { t } from '../i18n/index.ts';

export interface BookCell {
  readonly text: string;
  /** The value comes from a formula: nobody typed it. */
  readonly counted: boolean;
}
export interface BookRow {
  readonly n: number;
  /** How deep the row is folded; 0: it is not. */
  readonly level: number;
  /** By the number of the column, from 0. */
  readonly cells: ReadonlyMap<number, BookCell>;
}
export interface BookSheet {
  readonly name: string;
  readonly rows: readonly BookRow[];
}

/** A small file can hold a very big one. */
const MOST = 200 * 1024 * 1024;
const notABook = () => new Error(t('This is not an .xlsx file. Open it in Excel and save it as an Excel workbook (.xlsx).', 'Это не файл .xlsx. Откройте его в Excel и сохраните как книгу Excel (.xlsx).'));

// ---------------------------------------------------------------------------------------------- the zip

type Part = () => Promise<string>;
async function inflated(packed: Uint8Array<ArrayBuffer>, room: { left: number }): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    room.left -= next.value.length;
    if (room.left < 0) {
      await reader.cancel();
      throw new Error(t('The file is too big.', 'Файл слишком большой.'));
    }
    chunks.push(next.value);
  }
  return new Uint8Array(await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer());
}
function partsOf(file: Uint8Array<ArrayBuffer>): Map<string, Part> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  // The list of the parts is at the end, before a comment nobody writes.
  let end = file.length - 22;
  while (end >= 0 && end > file.length - 66_000 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw notABook();
  const parts = new Map<string, Part>();
  const room = { left: MOST };
  const utf8 = new TextDecoder();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    const [method, size, name, extra, comment, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    parts.set(utf8.decode(file.subarray(at + 46, at + 46 + name)), async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const body = file.slice(from, from + size);
      return utf8.decode(method === 0 ? body : await inflated(body, room));
    });
    at += 46 + name + extra + comment;
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------- the XML

const NAMED: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (x: string): string =>
  x
    .replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,4});/gi, (all, code: string) => {
      if (!code.startsWith('#')) return NAMED[code] ?? all;
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/_x000D_/g, '')
    .replace(/\r\n?/g, '\n');

interface Tag {
  /** Without a prefix; a closing one begins with a slash. */
  readonly name: string;
  readonly about: string;
  /** What stands between this tag and the next. */
  readonly text: string;
}
function* tagsOf(xml: string): Generator<Tag> {
  let at = xml.indexOf('<');
  while (at >= 0) {
    const end = xml.indexOf('>', at);
    if (end < 0) return;
    const next = xml.indexOf('<', end);
    const inside = xml.slice(at + 1, end);
    const space = inside.search(/[\s/]/) === 0 ? inside.slice(1).search(/[\s/]/) + 1 : inside.search(/[\s/]/);
    const full = space > 0 ? inside.slice(0, space) : inside;
    const closing = full.startsWith('/');
    const name = full.slice(full.indexOf(':') + 1 || (closing ? 1 : 0));
    yield { name: closing ? `/${name}` : name, about: space > 0 ? inside.slice(space) : '', text: next < 0 ? '' : xml.slice(end + 1, next) };
    // A tag that closes itself: <c r="A1"/>.
    if (!closing && inside.endsWith('/')) yield { name: `/${name}`, about: '', text: '' };
    at = next;
  }
}
const attribute = (about: string, name: string): string | null => {
  const m = new RegExp(`(?:^|[\\s:])${name}=(?:"([^"]*)"|'([^']*)')`).exec(about);
  return m ? plain(m[1] ?? m[2] ?? '') : null;
};

/** Every text of the shared list: a text can be made of pieces of different colours, and how it is read aloud is not a part of it. */
function sharedOf(xml: string): string[] {
  const all: string[] = [];
  let [now, aloud] = ['', false];
  for (const { name, text } of tagsOf(xml)) {
    if (name === 'si') now = '';
    else if (name === 'rPh') aloud = true;
    else if (name === '/rPh') aloud = false;
    else if (name === 't' && !aloud) now += text;
    else if (name === '/si') all.push(plain(now));
  }
  return all;
}
/** Which of the looks of a cell show a number as a date. */
function datesOf(xml: string): boolean[] {
  const own = new Map<number, boolean>();
  const looks: boolean[] = [];
  let inside = false;
  for (const { name, about } of tagsOf(xml)) {
    if (name === 'numFmt') own.set(Number(attribute(about, 'numFmtId')), /[dy]/i.test((attribute(about, 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')));
    else if (name === 'cellXfs') inside = true;
    else if (name === '/cellXfs') inside = false;
    else if (name === 'xf' && inside) {
      const id = Number(attribute(about, 'numFmtId') ?? 0);
      looks.push(own.get(id) ?? ((id >= 14 && id <= 17) || id === 22));
    }
  }
  return looks;
}

/** A is 0, AA is 26. */
const columnOf = (at: string): number => [...at].reduce((n, x) => (x >= 'A' && x <= 'Z' ? n * 26 + x.charCodeAt(0) - 64 : n), 0) - 1;

interface Around {
  readonly shared: readonly string[];
  readonly dates: readonly boolean[];
  /** The day number 0 of this book, in days since 1970. */
  readonly zero: number;
}
function rowsOf(xml: string, { shared, dates, zero }: Around): BookRow[] {
  const rows: BookRow[] = [];
  let [n, level, column, kind, look] = [0, 0, -1, '', 0];
  let cells = new Map<number, BookCell>();
  let [value, inline, counted, aloud] = ['', '', false, false];
  for (const { name, about, text } of tagsOf(xml)) {
    if (name === 'row') {
      n = Number(attribute(about, 'r') ?? n + 1);
      level = Number(attribute(about, 'outlineLevel') ?? 0);
      [cells, column] = [new Map(), -1];
    } else if (name === '/row') rows.push({ n, level, cells });
    else if (name === 'c') {
      const at = attribute(about, 'r');
      column = at === null ? column + 1 : columnOf(at);
      [kind, look] = [attribute(about, 't') ?? 'n', Number(attribute(about, 's') ?? 0)];
      [value, inline, counted] = ['', '', false];
    } else if (name === 'f') counted = true;
    else if (name === 'v') value = plain(text);
    else if (name === 'rPh') aloud = true;
    else if (name === '/rPh') aloud = false;
    else if (name === 't' && !aloud) inline += plain(text);
    else if (name === '/c') {
      let said = kind === 's' ? (shared[Number(value)] ?? '') : kind === 'inlineStr' ? inline : kind === 'e' ? '' : value;
      if (kind === 'n' && value !== '' && dates[look] && Number(value) > 0 && Number(value) < 200_000) said = new Date((Math.floor(Number(value)) + zero) * 86_400_000).toISOString().slice(0, 10);
      if (said.trim() !== '') cells.set(column, { text: said, counted });
    }
  }
  return rows;
}

/** The sheets a person can see, in their order. */
export async function readBook(file: Uint8Array<ArrayBuffer>): Promise<BookSheet[]> {
  const parts = partsOf(file);
  const read = async (path: string): Promise<string> => (await parts.get(path)?.()) ?? '';
  const book = await read('xl/workbook.xml');
  if (book === '') throw notABook();
  const where = new Map<string, string>();
  for (const { name, about } of tagsOf(await read('xl/_rels/workbook.xml.rels'))) {
    if (name !== 'Relationship') continue;
    const target = attribute(about, 'Target') ?? '';
    where.set(attribute(about, 'Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const around: { shared: string[]; dates: boolean[]; zero: number } = { shared: sharedOf(await read('xl/sharedStrings.xml')), dates: datesOf(await read('xl/styles.xml')), zero: -25_569 };
  const sheets: BookSheet[] = [];
  for (const { name, about } of tagsOf(book)) {
    if (name === 'workbookPr' && /^(1|true)$/.test(attribute(about, 'date1904') ?? '')) around.zero = -24_107;
    if (name !== 'sheet' || (attribute(about, 'state') ?? 'visible') !== 'visible') continue;
    const xml = await read(where.get(attribute(about, 'id') ?? '') ?? '');
    sheets.push({ name: attribute(about, 'name') ?? '', rows: rowsOf(xml, around) });
  }
  return sheets;
}
