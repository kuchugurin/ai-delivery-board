// The formats a report is taken away in, and how a file gets to the person: made here, in the browser, and saved by it. Nothing is sent anywhere.
import { focusOf } from '../export/focus';
import type { Account } from '../export/focus';
import { csvOfTable, jsonOf } from '../export/report';
import type { Format, Report } from '../export/report';
import type { WorkLine } from '../export/work';
import { xlsxOf } from '../export/xlsx';
import { locale, t } from '../i18n';

export const FORMAT_WORDS: Readonly<Record<Format, { readonly title: string; readonly hint: () => string }>> = {
  xlsx: { title: 'Excel', hint: () => t('Totals, and a sheet for every table', 'Итоги и лист для каждой таблицы') },
  pdf: { title: 'PDF', hint: () => t('A report on paper, saved from the print window', 'Отчёт, сохраняется из окна печати') },
  csv: { title: 'CSV', hint: () => t('All the work line by line, in one table', 'Вся работа построчно, одной таблицей') },
  json: { title: 'JSON', hint: () => t('The same report for your own programs', 'Тот же отчёт для своих программ') },
  focus: { title: 'FOCUS 1.5', hint: () => t('An open format, for FinOps tools', 'Открытый формат для FinOps-систем') },
};

export interface Taken {
  readonly report: Report;
  readonly lines: readonly WorkLine[];
  readonly account: Account;
}

export function saveAs(name: string, type: string, content: string | Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
/** Everything but paper, which the page prints itself. */
export async function saveTaken(format: Exclude<Format, 'pdf'>, { report, lines, account }: Taken): Promise<void> {
  switch (format) {
    case 'xlsx': return saveAs(`${report.name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', await xlsxOf(report, t('Summary', 'Итоги')));
    case 'csv': return saveAs(`${report.name}.csv`, 'text/csv;charset=utf-8', csvOfTable(report.work, locale()));
    case 'json': return saveAs(`${report.name}.json`, 'application/json', jsonOf(report));
    case 'focus': return saveAs(`${report.name}-focus.csv`, 'text/csv;charset=utf-8', focusOf(lines, account));
  }
}
