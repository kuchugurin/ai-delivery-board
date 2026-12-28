// What the agent said when it handed the card over: what it decided without the human stands first, because nobody else will tell; then what was done and
// why, what the review found, and the risks for the data. Read before accepting, and later to find out why it was done this way.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton } from '../design-system';
import { REPORT_PARTS, reportAsked } from '../domain/board';
import type { Card, Report } from '../domain/board';
import type { HandOver } from '../api/client';
import { isAccepted } from '../domain/economics';
import { t } from '../i18n';
import { modelTitle } from './EconomicsBlock';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { deciderOf, toldOf } from './story';
import type { Story, Told } from './story';
import { agentName } from './whoDid';
import styles from './Kanban.module.css';
import trust from './Trust.module.css';

const partTitle = (part: keyof Report) =>
  part === 'solution' ? t('What was done and why', 'Что сделано и почему') : part === 'review' ? t('What the review found', 'Что нашло ревью') : t('Risks for the data', 'Риски для данных');

const hasReport = (h: HandOver | null): h is HandOver => h !== null && REPORT_PARTS.some((part) => h[part] !== null);

function Row({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <tr data-prose="">
      <th scope="row">{name}</th>
      <td>{children}</td>
    </tr>
  );
}

function ReportTable({ told, caption }: { readonly told: Told; readonly caption?: string }) {
  const { own, said } = told;
  return (
    <table className={`${styles.grid} ${styles.sheet}`} aria-label={caption ?? t("Agent's report", 'Отчёт агента')}>
      {caption === undefined ? null : <caption>{caption}</caption>}
      <tbody>
        {own === null ? null : (
          <Row name={t('Decided by itself', 'Решил сам')}>
            {own.length === 0 ? (
              <span className={styles.factNote}>{t('nothing', 'ничего')}</span>
            ) : (
              <ul className={styles.pullList} data-kanban-own-decisions="">
                {own.map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ul>
            )}
          </Row>
        )}
        {REPORT_PARTS.map((part) =>
          !said || said[part] === null ? null : (
            <Row key={part} name={partTitle(part)}>
              <span className={trust.said}>{said[part]}</span>
            </Row>
          ),
        )}
      </tbody>
    </table>
  );
}

/** "22.12.2026 · Claude Code · sent back": an earlier report is read together with what came of it. */
function captionOf(told: Told, list: readonly HandOver[], modelName: (id: string) => string): string {
  const { said } = told;
  const by = said?.outcome_at ? deciderOf(list, said.outcome_at) : null;
  const end = said?.outcome === 'returned' ? t('sent back', 'вернули') : said?.outcome === 'accepted' ? t('accepted', 'приняли') : null;
  const who = !said || said.agent === null ? null : [agentName(said.agent), said.model ? modelName(said.model) : null].filter(Boolean).join(' · ');
  return [formatDate(told.at.slice(0, 10)), who, end === null || by === null ? end : `${end}: ${by}`].filter(Boolean).join(' · ');
}

/** `former`: there is other code now than the one the report speaks of, so it says when it was written. */
export function HandOverBlock({ card, story, former = false }: { readonly card: Card; readonly story: Story | null; readonly former?: boolean }) {
  const { economics } = useKanban();
  const [all, setAll] = useState(false);
  const list = story?.list ?? [];
  const [last, ...before] = toldOf(card, list);
  const older = before.filter((x) => hasReport(x.said) || (x.own?.length ?? 0) > 0);
  const accepted = isAccepted(card.stage);
  const empty = last === undefined || (last.own === null && !hasReport(last.said));
  // Accepted before the board kept this: nothing to say about it. A small card owes no report.
  const owed = story !== null && story.error === null && !hasReport(last?.said ?? null) && reportAsked(card).length > 0 && (accepted ? list.length > 0 : card.stage === 'verify');
  if (!story?.error && empty && !owed && older.length === 0) return null;
  return (
    <section className={styles.viewSection} aria-label={t("Agent's report", 'Отчёт агента')} data-kanban-hand-over="">
      <h3 className={`${styles.recordHead} ${styles.headRow}`}>
        <span className={styles.recordHeadMain}>{t("Agent's report", 'Отчёт агента')}</span>
        {former && last !== undefined ? <span className={styles.factNote}>{formatDate(last.at.slice(0, 10))}</span> : null}
        {!all && older.length > 0 ? (
          <CtbButton variant="quiet" size="sm" className={styles.more} onPress={() => setAll(true)}>
            {t(`${older.length} from earlier`, `Ещё ${older.length}, раньше`)}
          </CtbButton>
        ) : null}
      </h3>
      {story?.error ? <p className={styles.gateNote}>{story.error}</p> : null}
      {empty || last === undefined ? null : <ReportTable told={last} />}
      {owed ? (
        <p className={styles.panelNote} data-kanban-no-report="">
          {accepted ? t('Accepted without a report.', 'Принято без отчёта.') : t('No report. You can still accept the card.', 'Отчёта нет. Принять можно и без него.')}
        </p>
      ) : null}
      {all ? older.map((x) => <ReportTable key={x.at} told={x} caption={captionOf(x, list, (id) => modelTitle(economics?.config ?? null, id))} />) : null}
    </section>
  );
}
