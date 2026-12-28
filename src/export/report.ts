// A report that is taken away as a file. Whoever has the numbers puts them into this shape once (kanban/myReport.ts); every format is made of it, so
// a book, a page on paper and a file for a program say the same. A pure module with no I/O and no clock.

/** The formats a report is taken away in. */
export const FORMATS = ['xlsx', 'pdf', 'csv', 'json', 'focus'] as const;
export type Format = (typeof FORMATS)[number];

/** `usd`: dollars; `rate`: dollars for one of something, with more digits; `part`: from 0 to 1; `day`: YYYY-MM-DD. */
export type Kind = 'text' | 'day' | 'usd' | 'rate' | 'count' | 'part';
export type Cell = string | number | null;
export interface Column {
  /** The name for programs; `title` is for people. */
  readonly id: string;
  readonly title: string;
  readonly kind: Kind;
  /** Also on paper, where there is less room. */
  readonly print?: true;
  /** In a workbook: long texts go into lines in a column of this width. */
  readonly wide?: number;
  /** In a workbook: what a cell is chosen from. A column of another table is an offer only: anything else can be typed as well. */
  readonly choices?: readonly string[] | { readonly table: string; readonly column: string };
}
export interface Table {
  readonly id: string;
  readonly title: string;
  readonly columns: readonly Column[];
  readonly rows: readonly (readonly Cell[])[];
  readonly total?: readonly Cell[];
  /** How many lines go to paper, the first ones; not said: the table is not printed. */
  readonly print?: number;
}
export interface Report {
  /** Of the file, without an ending. */
  readonly name: string;
  readonly title: string;
  /** Whose numbers these are. */
  readonly place: string;
  readonly from: string;
  readonly to: string;
  readonly summary: readonly { readonly id: string; readonly title: string; readonly kind: Kind; readonly value: Cell }[];
  /** The spend by days, weeks or months: what is paid by the token on top of the work by subscription. */
  readonly bars: readonly { readonly title: string; readonly subscription: number; readonly api: number }[];
  /** What the numbers mean and how much can be asked of them. */
  readonly notes: readonly string[];
  readonly tables: readonly Table[];
  /** All the work in one table, line by line: what a spreadsheet or a program can count anew. */
  readonly work: Table;
}

/** Money is kept to a millionth: a sum of many lines then still agrees with the page. */
export const exact = (x: number): number => Math.round(x * 1e6) / 1e6;

/** Titles are typed by people: what begins like a formula must stay a word in a spreadsheet. */
export const word = (x: string, separator: string): string => {
  const safe = /^[=+\-@\t\r]/.test(x) ? `'${x}` : x;
  return safe.includes(separator) || /["\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
/** For a spreadsheet in this language: where a comma stands inside numbers, a semicolon stands between them. */
export function csvOf(lines: readonly (readonly Cell[])[], locale: string): string {
  const comma = (0.5).toLocaleString(locale).includes(',');
  const separator = comma ? ';' : ',';
  const say = (x: Cell): string => (x === null ? '' : typeof x === 'string' ? word(x, separator) : ((n) => (comma ? n.replace('.', ',') : n))(String(exact(x))));
  return `\uFEFF${lines.map((line) => line.map(say).join(separator)).join('\r\n')}\r\n`;
}
export const csvOfTable = (x: Table, locale: string): string => csvOf([x.columns.map((c) => c.title), ...x.rows], locale);

/** For programs: the names do not depend on the language, dollars are numbers. */
export function jsonOf(r: Report): string {
  const plain = (x: Cell): Cell => (typeof x === 'number' ? exact(x) : x);
  const named = (x: Table) => x.rows.map((row) => Object.fromEntries(x.columns.map((c, i) => [c.id, plain(row[i] ?? null)])));
  return `${JSON.stringify({ schema: 1, title: r.title, place: r.place, from: r.from, to: r.to, currency: 'USD', summary: Object.fromEntries(r.summary.map((x) => [x.id, plain(x.value)])), notes: r.notes, ...Object.fromEntries([...r.tables, r.work].map((x) => [x.id, named(x)])) }, null, 1)}\n`;
}

/** Letters, digits, dots and hyphens: a name every system takes. */
export const fileName = (...parts: readonly string[]): string => parts.map((x) => x.normalize('NFC').replace(/[^\p{L}\p{N}.]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '')).filter(Boolean).join('-').slice(0, 120);
