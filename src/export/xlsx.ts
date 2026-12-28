// A workbook of Excel, written without packages: a zip of a few XML files (ECMA-376). The first sheet is the summary, then a sheet for every table.
// Text goes in as text (inlineStr), so nothing typed by people becomes a formula. A pure module with no I/O and no clock.
import { t } from '../i18n/index.ts';
import type { Cell, Column, Kind, Report, Table } from './report.ts';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';

/** What XML cannot hold is dropped; a cell of Excel holds so many characters and not one more. */
const text = (x: string): string =>
  x
    .slice(0, 32_000)
    .replace(/[^\P{Cc}\t\n\r]|\p{Cs}|[\uFFFE\uFFFF]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// ---------------------------------------------------------------------------------------------- how a cell looks

const FORMATS: Readonly<Record<Kind, number>> = { text: 0, day: 14, usd: 164, rate: 165, count: 3, part: 9 };
const KINDS = Object.keys(FORMATS) as Kind[];
/** `total` closes a table with a line above it; `value` is a number of the summary. */
const LOOKS = ['plain', 'total', 'head', 'title', 'note', 'value', 'lines'] as const;
type Look = (typeof LOOKS)[number];
const styleOf = (look: Look, kind: Kind): number => LOOKS.indexOf(look) * KINDS.length + KINDS.indexOf(kind);
const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="[$$-409]#,##0.00"/><numFmt numFmtId="165" formatCode="[$$-409]#,##0.0000"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF5F6B73"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEBF0F1"/></patternFill></fill></fills>
<borders count="2"><border/><border><left/><right/><top style="thin"><color rgb="FF9AA5AB"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${LOOKS.length * KINDS.length}">${LOOKS.flatMap((look) => KINDS.map((kind) => {
  const [font, fill, border] = { plain: [0, 0, 0], total: [1, 0, 1], head: [1, 2, 0], title: [2, 0, 0], note: [3, 0, 0], value: [1, 0, 0], lines: [0, 0, 0] }[look] as [number, number, number];
  const align = look === 'head' ? `<alignment vertical="center" wrapText="1"${kind === 'text' || kind === 'day' ? '' : ' horizontal="right"'}/>` : look === 'note' || look === 'lines' ? '<alignment vertical="top" wrapText="1"/>' : look === 'value' ? '<alignment horizontal="right"/>' : '';
  return `<xf numFmtId="${look === 'head' ? 0 : FORMATS[kind]}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1">${align}</xf>` : '/>'}`;
})).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// ---------------------------------------------------------------------------------------------- sheets

/** 0 is A, 26 is AA. */
export const letterOf = (i: number): string => (i < 26 ? '' : letterOf(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
/** Days since the end of 1899: how Excel keeps a date. The time is a part of the day; in the cell only the day is seen. */
const serial = (at: string): number => Date.parse(`${at.length > 10 ? at : `${at}T00:00:00`}Z`) / 86_400_000 + 25_569;
const cell = (at: string, x: Cell, kind: Kind, look: Look): string => {
  const style = styleOf(look, kind);
  if (x === null || x === '') return look === 'plain' || look === 'lines' ? '' : `<c r="${at}" s="${style}"/>`;
  if (typeof x === 'number') return `<c r="${at}" s="${style}"><v>${Math.round(x * 1e6) / 1e6}</v></c>`;
  if (kind === 'day' && look !== 'head' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d)?$/.test(x)) return `<c r="${at}" s="${style}"><v>${serial(x)}</v></c>`;
  return `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${text(x)}</t></is></c>`;
};
const row = (n: number, cells: string, high?: number): string => `<row r="${n}"${high ? ` ht="${high}" customHeight="1"` : ''}>${cells}</row>`;
const widths = (list: readonly number[]): string => `<cols>${list.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;

/** Printed, a sheet is as wide as a page and as long as it needs. */
const FIT = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
const pageOf = (side: 'portrait' | 'landscape'): string => `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${side}" fitToHeight="0"/>`;

const WIDE: Readonly<Record<Kind, number>> = { text: 14, day: 12, usd: 13, rate: 13, count: 14, part: 10 };
function widthOf(c: Column, x: Table, at: number): number {
  if (c.wide) return c.wide;
  if (c.kind !== 'text') return WIDE[c.kind];
  const longest = x.rows.slice(0, 300).reduce((n, r) => Math.max(n, String(r[at] ?? '').length), c.title.length);
  return Math.min(60, Math.max(WIDE.text, longest + 2));
}
/** How many lines a title takes in a column this wide. */
const linesIn = (title: string, wide: number): number => {
  let [lines, left] = [1, wide];
  for (const w of title.split(' ')) {
    if (w.length > left && left < wide) [lines, left] = [lines + 1, wide];
    left -= w.length + 1;
  }
  return lines;
};
/** The cells of a column of another sheet, as many as anybody fills in. */
const cellsOf = (sheet: string, column: number): string => {
  const letter = letterOf(column);
  return `'${sheet.replaceAll("'", "''")}'!$${letter}$2:$${letter}$500`;
};
/** `book`: the tables of the workbook and the names of their sheets, for the cells that are chosen from another one. */
function sheetOf(x: Table, book: readonly (readonly [Table, string])[] = []): string {
  const wide = x.columns.map((c, i) => widthOf(c, x, i));
  const high = 15 * Math.max(...x.columns.map((c, i) => linesIn(c.title, (wide[i] ?? 10) - 2))) + 4;
  const line = (n: number, cells: readonly Cell[], look: Look) => row(n, x.columns.map((c, i) => cell(`${letterOf(i)}${n}`, cells[i] ?? null, c.kind, look)).join(''));
  const last = letterOf(x.columns.length - 1);
  // Texts in lines: then every cell of the row begins at its top.
  const tall = x.columns.some((c) => c.wide);
  const listOf = (from: NonNullable<Column['choices']>): string | null => {
    if (!('table' in from)) return `"${from.join(',')}"`;
    const [there, name] = book.find(([y]) => y.id === from.table) ?? [];
    return there && name ? cellsOf(name, there.columns.findIndex((c) => c.id === from.column)) : null;
  };
  const chosen = x.columns.flatMap(({ choices }, i) => {
    const list = choices ? listOf(choices) : null;
    return choices && list ? [`<dataValidation type="list" allowBlank="1" showErrorMessage="${'table' in choices ? 0 : 1}" sqref="${letterOf(i)}2:${letterOf(i)}2000"><formula1>${text(list)}</formula1></dataValidation>`] : [];
  });
  return `${HEAD}<worksheet xmlns="${MAIN}">${FIT}<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${widths(wide)}<sheetData>${row(1, x.columns.map((c, i) => cell(`${letterOf(i)}1`, c.title, c.kind, 'head')).join(''), high)}${x.rows.map((r, i) => line(i + 2, r, tall ? 'lines' : 'plain')).join('')}${x.total ? line(x.rows.length + 2, x.total, 'total') : ''}</sheetData>${x.rows.length > 0 ? `<autoFilter ref="A1:${last}${x.rows.length + 1}"/>` : ''}${chosen.length > 0 ? `<dataValidations count="${chosen.length}">${chosen.join('')}</dataValidations>` : ''}${pageOf('landscape')}</worksheet>`;
}
function summaryOf(r: Report): string {
  let n = 0;
  const lines: string[] = [];
  const put = (cells: string, high?: number) => void lines.push(row(n, cells, high));
  const next = () => `${++n}`;
  put(cell(`A${next()}`, r.title, 'text', 'title'), 24);
  put(cell(`A${next()}`, r.place, 'text', 'plain'));
  n += 1;
  put(cell(`A${next()}`, t('First day', 'Первый день'), 'text', 'plain') + cell(`B${n}`, r.from, 'day', 'value'));
  put(cell(`A${next()}`, t('Last day', 'Последний день'), 'text', 'plain') + cell(`B${n}`, r.to, 'day', 'value'));
  n += 1;
  for (const x of r.summary) put(cell(`A${next()}`, x.title, 'text', 'plain') + cell(`B${n}`, x.value ?? '-', x.kind, 'value'));
  n += 1;
  const merged: string[] = [];
  for (const note of r.notes) {
    put(cell(`A${next()}`, note, 'text', 'note'), 15 * Math.ceil(note.length / 95) + 3);
    merged.push(`<mergeCell ref="A${n}:F${n}"/>`);
  }
  return `${HEAD}<worksheet xmlns="${MAIN}">${FIT}${widths([44, 18, 14, 14, 14, 14])}<sheetData>${lines.join('')}</sheetData>${merged.length > 0 ? `<mergeCells count="${merged.length}">${merged.join('')}</mergeCells>` : ''}${pageOf('portrait')}</worksheet>`;
}
/** Excel takes 31 characters, without a few signs, and no two alike. */
function namesOf(titles: readonly string[]): string[] {
  const taken = new Set<string>();
  return titles.map((title) => {
    const base = title.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) || 'Sheet';
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

export async function xlsxOf(r: Report, first: string): Promise<Uint8Array<ArrayBuffer>> {
  const tables = [...r.tables, r.work];
  return bookOf(namesOf([first, ...tables.map((x) => x.title)]), [summaryOf(r), ...tables.map((x) => sheetOf(x))]);
}
/** A book of tables alone. */
export function xlsxOfTables(tables: readonly Table[]): Promise<Uint8Array<ArrayBuffer>> {
  const names = namesOf(tables.map((x) => x.title));
  const book = tables.map((x, i) => [x, names[i] ?? ''] as const);
  return bookOf(names, tables.map((x) => sheetOf(x, book)));
}

function bookOf(names: readonly string[], sheets: readonly string[]): Promise<Uint8Array<ArrayBuffer>> {
  const each = (of: (n: number) => string) => sheets.map((_, i) => of(i + 1)).join('');
  return zipOf([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>${each((n) => `<sheet name="${text(names[n - 1] ?? '')}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${RELS}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((xml, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
  ]);
}

// ---------------------------------------------------------------------------------------------- the zip

const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of data) c = (TABLE[(c ^ x) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function packed(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
async function zipOf(parts: readonly (readonly [string, string])[]): Promise<Uint8Array<ArrayBuffer>> {
  const utf8 = new TextEncoder();
  const [bodies, list]: [Uint8Array[], Uint8Array[]] = [[], []];
  let at = 0;
  for (const [path, xml] of parts) {
    const [name, data] = [utf8.encode(path), utf8.encode(xml)];
    const body = await packed(data);
    // Version 2.0, names in UTF-8, deflate, the first day a zip knows: the same numbers always make the same file.
    const about = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 8, 0, 0x21].forEach((x, i) => about.setUint16(i * 2, x, true));
    [crc32(data), body.length, data.length].forEach((x, i) => about.setUint32(10 + i * 4, x, true));
    about.setUint16(22, name.length, true);
    const common = new Uint8Array(about.buffer);
    bodies.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, name, body);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    list.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, new Uint8Array(tail.buffer), name);
    at += 4 + common.length + name.length + body.length;
  }
  const size = list.reduce((n, x) => n + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, parts.length, true);
  end.setUint16(10, parts.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  const all = [...bodies, ...list, new Uint8Array(end.buffer)];
  const zip = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let to = 0;
  for (const x of all) {
    zip.set(x, to);
    to += x.length;
  }
  return zip;
}
