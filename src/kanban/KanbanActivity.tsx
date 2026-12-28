// What has happened while you were away: a story per card (or milestone) and day, made of the activity log. It answers three questions: what
// the agents did, what waits for your check, and where the rules said no. The full log, every write of a human or an agent and
// every refusal, is one press away: it is the evidence, and nothing here deletes from it.
import { useEffect, useState } from 'react';
import { CTB_REGISTER_WINDOW_ROWS, CTB_TABLE_ROW_HEIGHT, CtbEmptyState, CtbErrorState, CtbFieldInfo, CtbIcon, CtbLoadingState, CtbRadioGroup, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData } from '../design-system';
import type { ActivityEntry } from '../api/client';
import { agentTitle } from '../domain/agents';
import { localIso, placeTitle, stamp } from '../domain/board';
import type { Place } from '../domain/board';
import { hasTimeline } from '../domain/timeline';
import { t, word } from '../i18n';
import { actionOf, chainOf, digest, refusalWords, refusalsIn, ruleHints, tally } from './digest';
import type { DigestItem, DigestStep } from './digest';
import { modelTitle } from './EconomicsBlock';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { personName } from './story';
import { finds } from './view';
import styles from './Kanban.module.css';
import trust from './Trust.module.css';

type ActivityView = 'cards' | 'refused' | 'log';

// Russian uses nouns: a past tense would guess the gender of the reader, and a refused step was never done.
const verbs = (): Record<string, string> => ({
  create: t('created', 'новая карточка'),
  import: t('imported a file', 'загрузка из файла'),
  import_dates: t('imported a file with milestones', 'загрузка из файла, с точками'),
  update: t('edited', 'правка'),
  move: t('moved', 'перенос'),
  reorder: t('changed the order', 'смена порядка'),
  shelve: t('took off the board', 'снятие с доски'),
  restore: t('returned', 'возврат'),
  delete: t('deleted', 'удаление'),
  ask: t('asked you a question', 'вопрос вам'),
  answer: t('answered a question', 'ответ на вопрос'),
  withdraw: t('took a question back', 'вопрос снят'),
  wip: t('changed a WIP limit', 'новый WIP-лимит'),
  acceptance: t('changed who accepts work', 'смена того, кто принимает работу'),
  ack: t('read the journal', 'чтение журнала'),
  artifacts: t('created templates', 'шаблоны документов'),
  take: t('took into work', 'взятие в работу'),
  leave: t('left the card', 'освобождение'),
  code: t('accepted the new code', 'приёмка нового кода'),
  commit: t('committed', 'коммит'),
  push: t('pushed', 'отправка'),
  timeline_add: t('added the milestone', 'новая точка'),
  timeline_edit: t('edited the milestone', 'правка точки'),
  timeline_shift: t('moved the date', 'сдвиг даты'),
  timeline_explain: t('said why the date moved', 'причина сдвига'),
  timeline_plan: t('planned the days of cards', 'дни карточек'),
  timeline_reach: t('marked the milestone as reached', 'отметка "пройдена"'),
  timeline_reopen: t('reopened the milestone', 'возврат точки в работу'),
  timeline_cancel: t('cancelled the milestone', 'отмена точки'),
  timeline_remove: t('removed the milestone', 'удаление точки'),
  timeline_pause: t('paused the project', 'пауза проекта'),
  timeline_resume: t('resumed the project', 'продолжение проекта'),
  timeline_cancel_project: t('cancelled the project', 'отмена проекта'),
  timeline_restore_project: t('brought the project back', 'возврат проекта'),
  timeline: t('changed the timeline', 'правка сроков'),
  requirement_change: t('changed a requirement', 'новые слова требования'),
  requirement_drop: t('dropped a requirement', 'снятие требования'),
  requirement: t('changed a requirement', 'правка требования'),
});
const place = (p: string) => placeTitle(p as Place);

function stepWords(s: DigestStep): string {
  const what = s.action === 'move' && s.to !== null ? `→ ${place(s.to)}` : (verbs()[s.action] ?? s.action);
  return s.times > 1 ? `${what} ×${s.times}` : what;
}

function dayWords(day: string): string {
  const today = localIso(new Date()).slice(0, 10);
  const yesterday = localIso(new Date(Date.now() - 86_400_000)).slice(0, 10);
  return day === today ? t('Today', 'Сегодня') : day === yesterday ? t('Yesterday', 'Вчера') : formatDate(day);
}

export function KanbanActivity() {
  const { activity: report, activityError: error, seenActivity, markActivitySeen, board, openCardRef, openTimeline, economics, filter, saidIn } = useKanban();
  const [view, setView] = useState<ActivityView>('cards');
  // What was new when the tab was opened stays marked until it is left, although it now counts as seen.
  const [since, setSince] = useState<number | null>(seenActivity);
  if (since === null && seenActivity !== null) setSince(seenActivity);
  useEffect(markActivitySeen, [markActivitySeen]);

  if (error !== null && report === null) {
    return (
      <div className={styles.center}>
        <CtbErrorState title={t('The activity log did not load', 'Журнал действий не загрузился')} description={error} />
      </div>
    );
  }
  if (report === null || board === null) {
    return (
      <div className={styles.center}>
        <CtbLoadingState label={t('Reading the log…', 'Читаю журнал…')} />
      </div>
    );
  }

  const seen = since ?? Number.MAX_SAFE_INTEGER;
  const titles = new Map([...board.cards, ...board.archive, ...board.trash, ...(board.timeline?.milestones ?? [])].map((x) => [x.id, x.title]));
  const who = (s: DigestItem) => (s.human ? personName(s) : agentTitle(s.who ?? '') || t('Agent, unnamed', 'Агент без имени'));
  const model = (id: string | null) => (id === null ? '' : ` · ${modelTitle(economics?.config ?? null, id)}`);
  const found = finds(board, filter.query, saidIn);
  const searched = filter.query.trim() !== '';
  const stories = digest(report.entries, seen).filter((s) => found(s.card ?? s.milestone));
  const refused = stories.filter((s) => s.refusals.length > 0);
  const news = tally(report.entries, seen);
  const last = report.entries.find((e) => e.n <= seen);
  const fresh = report.entries.some((e) => e.n > seen);

  const facts = [
    { n: news.byAgents, label: word(news.byAgents, ['card changed by agents', 'cards changed by agents'], ['карточку меняли агенты', 'карточки меняли агенты', 'карточек меняли агенты']) },
    { n: news.handedOver, label: t('handed over for your check', 'сдано вам на проверку') },
    { n: news.asked, label: word(news.asked, ['question to you', 'questions to you'], ['вопрос вам', 'вопроса вам', 'вопросов вам']) },
    { n: news.accepted, label: word(news.accepted, ['accepted', 'accepted'], ['принята', 'приняты', 'принято']) },
    { n: news.refused, label: word(news.refused, ['refusal by the rules', 'refusals by the rules'], ['отказ по правилам', 'отказа по правилам', 'отказов по правилам']) },
  ].filter((f) => f.n > 0);

  const milestoneOfStory = (id: string) =>
    titles.has(id) ? (
      <button type="button" className={trust.storyTitle} onClick={() => openTimeline(id)}>
        {titles.get(id)}
      </button>
    ) : (
      <span className={trust.storyTitle}>{t('A milestone that was removed', 'Удалённая точка')}</span>
    );
  const story = (s: DigestItem) => (
    <li key={s.key} className={trust.story} data-fresh={s.fresh ? '' : undefined} data-kanban-story={s.card ?? s.milestone ?? ''}>
      <span className={trust.time}>{s.until.slice(11, 16)}</span>
      <span className={trust.storyBody}>
        {s.milestone !== null ? (
          milestoneOfStory(s.milestone)
        ) : s.card === null ? (
          <span className={trust.storyTitle}>{t('The board', 'Доска')}</span>
        ) : (
          <button type="button" className={trust.storyTitle} onClick={() => openCardRef(s.card as string)}>
            <span className={styles.cardNumber}>{s.card}</span> {titles.get(s.card) ?? t('no longer on the board', 'уже не на доске')}
          </button>
        )}
        {s.steps.length > 0 ? (
          <span className={trust.steps}>
            {who(s)}
            {model(s.model)}: {s.steps.map(stepWords).join(', ')}
          </span>
        ) : null}
        {s.refusals.map((r) => {
          const hints = ruleHints(r.code, r.actions, hasTimeline(board));
          return (
            <span key={r.code} className={trust.refused} data-kanban-refusal={r.code}>
              <CtbIcon name="lock" size="sm" />
              <span>
                {s.steps.length === 0 ? `${who(s)}${model(s.model)}. ` : ''}
                {t('Refused', 'Отказ')}
                {r.times > 1 ? ` ×${r.times}` : ''}: {refusalWords(r.code, r.actions)}
              </span>
              {hints.length === 0 ? null : <CtbFieldInfo label={t('Can this rule be changed', 'Можно ли изменить правило')} parts={hints} />}
            </span>
          );
        })}
      </span>
    </li>
  );
  const days = (items: readonly DigestItem[]) => {
    const out = new Map<string, DigestItem[]>();
    for (const s of items) out.set(s.day, [...(out.get(s.day) ?? []), s]);
    return [...out].map(([day, list]) => (
      <section key={day} className={trust.day} aria-label={dayWords(day)}>
        <h2 className={trust.dayHead}>{dayWords(day)}</h2>
        <ul className={trust.stories}>{list.map(story)}</ul>
      </section>
    ));
  };

  return (
    <div className={trust.activity} data-kanban-activity="">
      <div className={trust.top}>
        <p className={trust.news} data-kanban-news="">
          {since === null ? null : (
            <>
              <strong>{last === undefined ? t('New', 'Новое') : t(`New after ${stamp(last.at)}`, `Новое после ${stamp(last.at)}`)}:</strong>{' '}
              {!fresh ? t('nothing', 'ничего') : facts.length === 0 ? t('only small changes', 'только мелкие правки') : facts.map((f) => `${f.n} ${f.label}`).join(' · ')}
            </>
          )}
          <CtbFieldInfo
            label={t('What this is for', 'Зачем это')}
            parts={[
              { term: t('By card', 'По карточкам'), text: t('What the agents did while you were busy, and what waits for your check.', 'Что агенты сделали, пока вы были заняты, и что ждёт вашей проверки.') },
              { term: t('Refusals', 'Отказы'), text: t('Where a rule stopped them. If they repeat, an agent has misunderstood the process.', 'Где их остановило правило. Если отказы повторяются, агент не понял порядок.') },
              { term: t('Full log', 'Весь журнал'), text: t('Who changed what, and when.', 'Кто, что и когда менял.') },
            ]}
          />
        </p>
        <CtbRadioGroup
          label={t('What to show', 'Что показать')}
          labelHidden
          variant="segmented"
          className={trust.views}
          items={[
            { value: 'cards', label: t('By card', 'По карточкам') },
            { value: 'refused', label: `${t('Refusals', 'Отказы')} · ${refusalsIn(refused)}` },
            { value: 'log', label: `${t('Full log', 'Весь журнал')} · ${report.total}` },
          ]}
          value={view}
          onChange={(v) => setView(v as ActivityView)}
        />
      </div>
      {chainOf(report) === 'broken' ? (
        <p className={trust.broken} role="alert">
          <CtbIcon name="alert-triangle" size="sm" />
          {t(
            `The log was changed outside the board: the chain breaks at line ${report.broken_at}. What stands before that line can be trusted, the rest cannot be proved.`,
            `Журнал меняли мимо доски: цепочка рвётся на строке ${report.broken_at}. Тому, что до этой строки, верить можно, остальное недоказуемо.`,
          )}
        </p>
      ) : null}
      {view === 'log' ? (
        <Log entries={report.entries.filter((e) => found(e.card ?? e.milestone ?? null))} titles={titles} searched={searched} intact={chainOf(report) === 'whole'} />
      ) : (
        <div className={trust.feed}>
          {(view === 'refused' ? refused : stories).length === 0 ? (
            <CtbEmptyState
              icon="shield"
              title={searched ? t('Nothing found', 'Ничего не найдено') : view === 'refused' ? t('No refusals', 'Отказов нет') : t('Nothing here yet', 'Пока пусто')}
              description={
                searched
                  ? t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')
                  : view === 'refused'
                  ? t('The rules have not stopped anyone.', 'Правила никого не остановили.')
                  : t('Here you will see what the agents did while you were away.', 'Здесь будет видно, что агенты сделали без вас.')
              }
            />
          ) : (
            days(view === 'refused' ? refused : stories)
          )}
        </div>
      )}
    </div>
  );
}

const logColumns = (): CtbTableColumn[] => [
  { id: 'at', label: t('When', 'Когда'), width: '140px' },
  { id: 'who', label: t('Who', 'Кто'), width: 'minmax(0, 1fr)' },
  { id: 'model', label: t('Model', 'Модель'), width: 'minmax(0, 1fr)' },
  { id: 'card', label: t('Card', 'Карточка'), width: '96px' },
  { id: 'what', label: t('What', 'Что'), isRowHeader: true, width: 'minmax(0, 2fr)' },
  { id: 'outcome', label: t('Outcome', 'Итог'), width: 'minmax(0, 2fr)' },
];

function Log({ entries, titles, searched, intact }: { readonly entries: readonly ActivityEntry[]; readonly titles: ReadonlyMap<string, string>; readonly searched: boolean; readonly intact: boolean }) {
  const what = (e: ActivityEntry): string => {
    const action = actionOf(e);
    const route = e.from !== null && e.to !== null && e.from !== e.to ? `: ${place(e.from)} → ${place(e.to)}` : '';
    // Of a card these are the fields that have changed. Of a milestone they are only the names of what was sent, and say nothing to a person.
    const fields = e.card !== null && e.fields.length > 0 ? ` (${e.fields.join(', ')})` : '';
    const text = `${verbs()[action] ?? action}${route}${fields}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const dash = <span className={trust.muted}>-</span>;
  const rows: CtbTableRowData[] = entries.map((e) => ({
    id: String(e.n),
    at: stamp(e.at),
    // The log is evidence: an agent stands here under the name it gave.
    who: e.actor === 'agent' ? (e.agent?.name ?? t('Agent, unnamed', 'Агент без имени')) : e.person === undefined ? t('A person', 'Человек') : personName(e),
    model: e.agent?.model ?? dash,
    // Nobody but the log and agents calls a milestone by its number.
    card: e.card ?? (e.milestone ? <span title={titles.get(e.milestone)}>{e.milestone}</span> : (e.requirement ?? dash)),
    what: <span title={what(e)}>{what(e)}</span>,
    outcome: e.refused === null ? t('Done', 'Сделано') : <span className={trust.refusedCell}>{t('Refused', 'Отказ')}: {refusalWords(e.refused, [e.action])}</span>,
  }));
  return (
    <>
      {intact ? (
        <p className={trust.intact}>
          <CtbIcon name="check-circle" size="sm" />
          {t('The log is intact: every line is chained to the one before it.', 'Журнал цел: каждая строка связана с предыдущей.')}
        </p>
      ) : null}
      <CtbTable
        ariaLabel={t('Activity log', 'Журнал действий')}
        className={trust.log}
        columns={logColumns()}
        rows={rows}
        bodyScroll
        fitWidth
        rowHeight={CTB_TABLE_ROW_HEIGHT}
        windowRows={CTB_REGISTER_WINDOW_ROWS}
        emptyContent={<CtbEmptyState icon="shield" title={searched ? t('Nothing found', 'Ничего не найдено') : t('Nothing here yet', 'Пока пусто')} description={searched ? t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.') : t('Every change to the board will be recorded here.', 'Здесь появится каждое изменение доски.')} />}
      />
    </>
  );
}
