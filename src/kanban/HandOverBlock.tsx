// What the agent said when it handed a big or sensitive card over: read before accepting, and later to find out why it was done
// this way. It comes from the database of the board (server/hand-overs.ts), so it is asked for when a card is opened.
import { useEffect, useState } from 'react';
import { CtbButton, CtbFieldInfo } from '../design-system';
import { REPORT_PARTS, reportAsked } from '../domain/board';
import type { Card, Report } from '../domain/board';
import { api } from '../api/client';
import type { HandOver } from '../api/client';
import { isAccepted } from '../domain/economics';
import { t } from '../i18n';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';
import trust from './Trust.module.css';

const partTitle = (part: keyof Report) =>
  part === 'solution' ? t('What was done and why', 'Что сделано и почему') : part === 'review' ? t('What the review found', 'Что нашло ревью') : t('Risks for the data', 'Риски для данных');

const about = () => [
  { term: t('Why', 'Зачем'), text: t('You accept a big task without reading the code, and find later why it was done this way.', 'Большую задачу можно принять, не читая код, а потом найти, почему сделали именно так.') },
  { term: t('Who writes', 'Кто пишет'), text: t('The agent, in two or three sentences, when it hands the card over in Verify.', 'Агент, две-три фразы, когда сдаёт карточку в Verify.') },
  { term: t('Where it is', 'Где лежит'), text: t('In the database of the board. No files appear in the project.', 'В базе доски. Файлов в проекте не появляется.') },
];

const hasReport = (h: HandOver) => REPORT_PARTS.some((part) => h[part] !== null);

function Said({ handOver }: { readonly handOver: HandOver }) {
  const { agent, model, at, outcome } = handOver;
  const who = agent === null ? t('You', 'Вы') : [agent || t('An agent', 'Агент'), model].filter(Boolean).join(' · ');
  const end = outcome === 'returned' ? t('sent back', 'вернули') : outcome === 'accepted' ? t('accepted', 'приняли') : null;
  return (
    <div className={trust.handOver}>
      {REPORT_PARTS.map((part) =>
        handOver[part] === null ? null : (
          <div key={part}>
            <h4 className={trust.part}>{partTitle(part)}</h4>
            <p className={trust.said}>{handOver[part]}</p>
          </div>
        ),
      )}
      <p className={styles.factNote}>{[who, formatDate(at.slice(0, 10)), end].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

export function HandOverBlock({ card }: { readonly card: Card }) {
  const { tenant } = useKanban();
  const [read, setRead] = useState<{ list: readonly HandOver[]; error: string | null } | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let left = false;
    api.handOvers(tenant, card.id).then(
      ({ hand_overs }) => left || setRead({ list: hand_overs, error: null }),
      (e: unknown) => left || setRead({ list: [], error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      left = true;
    };
  }, [tenant, card.id, card.updated_at]);
  if (read === null) return null;

  const [last, ...before] = read.list;
  const older = before.filter(hasReport);
  const accepted = isAccepted(card.stage);
  // Accepted before the board kept this: nothing to say about it. A small card owes no report.
  const owed = reportAsked(card).length > 0 && (accepted ? last !== undefined : card.stage === 'verify');
  const missing = last === undefined || !hasReport(last);
  if (read.error === null && missing && !owed && older.length === 0) return null;
  return (
    <section className={styles.criteriaBlock} aria-label={t('Report of the hand-over', 'Запись о сдаче')} data-kanban-hand-over="">
      <h3 className={styles.criteriaHead}>
        <span className={styles.criteriaHeadMain}>
          {t('Report of the hand-over', 'Запись о сдаче')} <CtbFieldInfo label={t('What it is for', 'Для чего она')} parts={about()} placement="bottom start" />
        </span>
      </h3>
      {read.error ? <p className={styles.gateNote}>{read.error}</p> : null}
      {last !== undefined && !missing ? <Said handOver={last} /> : null}
      {read.error === null && missing && owed ? (
        <p className={styles.factNote} data-kanban-no-report="">
          {accepted ? t('Accepted without a report.', 'Принято без записи.') : t('There is no report. You can accept the card as it is.', 'Записи нет. Принять карточку можно и так.')}
        </p>
      ) : null}
      {all ? older.map((h) => <Said key={h.at} handOver={h} />) : null}
      {!all && older.length > 0 ? (
        <div>
          <CtbButton variant="quiet" size="sm" onPress={() => setAll(true)}>
            {t(`${older.length} from earlier`, `Ещё ${older.length}, раньше`)}
          </CtbButton>
        </div>
      ) : null}
    </section>
  );
}
