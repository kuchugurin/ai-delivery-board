// The card window: in the middle, over a board that keeps working; it can be moved and resized. It opens in the middle every
// time, whatever has happened to the size of the browser meanwhile, and keeps the width the person gave it. Its header has the number and
// the icons, its body is tables: the facts, the acceptance criteria, the report of the hand-over, the costs, the commit of an accepted
// card, and the task record.

import { useEffect, useRef, useState } from 'react';
import { CtbButton, CtbCheckbox, CtbIconButton, CtbSelect, CtbServicePanel, CtbTextField } from '../design-system';
import type { CtbWindowGeometry } from '../design-system';
import { ACCEPTED_STAGES, SENSITIVE_DATA_CLASSES, STAGES, acceptedOnWord, checkerTitle, decisionsOf, hasCriteria, milestoneOf, ownDecisionsOf } from '../domain/board';
import type { Board, Card, Criterion, StageId } from '../domain/board';
import { returnsOf } from '../domain/insights';
import type { BoardMeta, GitView } from '../api/client';
import { ago, holderName, pullTrouble, pullWords } from './pulls';
import { t } from '../i18n';
import { mayChange, whyNot } from './abilities';
import { inStage } from './age';
import { CheckerRow } from './CheckerRow';
import { CardForm } from './CardForm';
import { CommitBlock } from './CommitBlock';
import { DecisionBar } from './DecisionBar';
import { EconomicsBlock } from './EconomicsBlock';
import { HandOverBlock } from './HandOverBlock';
import { PANEL_MAX, PANEL_MIN, PANEL_WIDTH, centred, inside, widthOf } from './geometry';
import { dataClassTitle, formatDate, trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import type { KanbanDialog } from './KanbanProvider';
import { Decisions, FormerCriteria, OwnDecisions, QuestionBlock } from './QuestionBlock';
import { Inline, MissingText, Points, RecordView } from './RecordView';
import { milestoneDay } from './view';
import styles from './Kanban.module.css';

const WIDTH_KEY = 'kanban-card-width';

function storedWidth(): number {
  try {
    return widthOf(localStorage.getItem(WIDTH_KEY));
  } catch {
    return PANEL_WIDTH;
  }
}
const areaNow = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Place and size of the window. `placed` lasts until the window is closed: the next one opens in the middle again. */
function useGeometry(isOpen: boolean) {
  const [area, setArea] = useState(areaNow);
  const [width, setWidth] = useState(storedWidth);
  const [placed, setPlaced] = useState<CtbWindowGeometry | null>(null);
  if (!isOpen && placed !== null) setPlaced(null);
  // Resizing the browser, its zoom and full screen all end up here.
  useEffect(() => {
    const onResize = () => setArea(areaNow());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const geometry = placed === null ? centred(area, width) : inside(area, placed);
  const place = (next: CtbWindowGeometry) => {
    setPlaced(next);
    if (next.width === geometry.width) return;
    setWidth(next.width);
    try {
      localStorage.setItem(WIDTH_KEY, String(Math.round(next.width)));
    } catch {
      /* a convenience, not data */
    }
  };
  return { geometry, place };
}

const shownIn = (dialog: KanbanDialog): string | null => (dialog === null ? null : dialog.kind === 'create' ? 'new' : dialog.id);

/** Whether anything has been pressed since the page was loaded. The browser's own flag outlives a reload. */
let pressed = false;
for (const kind of ['pointerdown', 'keydown']) window.addEventListener(kind, () => { pressed = true; }, { capture: true, once: true });

/**
 * The keyboard goes into the window when it opens or shows something else, and back to the card when it closes. `shown` names
 * what is in the window; a field that takes the focus by itself keeps it. A page that opens with a card in its address leaves the
 * focus where the browser put it: nobody has pressed anything yet.
 */
function useFocusInWindow(shown: string | null, id: string | null) {
  const from = useRef<{ element: Element | null; id: string | null }>({ element: null, id: null });
  useEffect(() => {
    const at = document.activeElement;
    const lost = at === null || at === document.body;
    if (shown === null) {
      const { element, id: last } = from.current;
      from.current = { element: null, id: null };
      const back = element?.isConnected ? element : last === null ? null : document.querySelector(`[data-kanban-card="${CSS.escape(last)}"]`);
      if (lost && back instanceof HTMLElement) back.focus({ preventScroll: true });
      return;
    }
    const body = document.querySelector<HTMLElement>('[data-ctb="service-panel-body"]');
    const inside = body?.closest('[data-ctb-window]')?.contains(at) ?? false;
    from.current = { element: lost || inside ? from.current.element : at, id };
    if (!inside && pressed) body?.focus({ preventScroll: true });
  }, [shown, id]);
}

export function CardPanel() {
  const { dialog, openDialog, board, meta, git, shelveCard, saving, can } = useKanban();
  const { geometry, place } = useGeometry(dialog !== null);
  const [editing, setEditing] = useState<string | null>(null);
  // Trash and archive are icons in the header; the reason form and a refusal show in the body of their own card.
  const [trashing, setTrashing] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; message: string } | null>(null);
  // The menu of a card asks for the form or for the reason; the window itself was opened by the same request.
  const [asked, setAsked] = useState(dialog);
  /** A title typed on the board begins the form anew; the provider has made sure that nothing unsaved is in it. */
  const [draft, setDraft] = useState(0);
  if (asked !== dialog) {
    setAsked(dialog);
    // Another card: the form, the reason and the refusal of the last one stay with it.
    if (shownIn(asked) !== shownIn(dialog)) {
      setEditing(null);
      setTrashing(null);
      setRefused(null);
    }
    if (dialog?.kind === 'create' && dialog.fields !== undefined) setDraft((n) => n + 1);
    if (dialog?.kind === 'edit' && dialog.start === 'form') setEditing(dialog.id);
    if (dialog?.kind === 'edit' && dialog.start === 'trash') {
      setEditing(null);
      setTrashing(dialog.id);
    }
  }
  useFocusInWindow(dialog === null ? null : `${shownIn(dialog)}:${editing}:${draft}`, dialog?.kind === 'edit' ? dialog.id : null);
  if (dialog === null || board === null) return null;
  const card = dialog.kind === 'edit' ? (board.cards.find((c) => c.id === dialog.id) ?? null) : null;
  const close = () => void openDialog(null);
  const isEditing = card !== null && editing === card.id;
  const title = dialog.kind === 'create' ? t('New card', 'Новая карточка') : `${t('Card', 'Карточка')} · ${card?.id ?? dialog.id}`;

  let body;
  if (dialog.kind === 'create') {
    body = <CardForm key={`new:${draft}`} card={null} fields={dialog.fields} board={board} onDone={close} onCancel={close} />;
  } else if (card === null) {
    body = <p className={styles.panelNote}>{t(`Card ${dialog.id} is not on the board: it was archived, trashed, deleted or changed in the file.`, `Карточки ${dialog.id} на доске нет: её убрали в архив или корзину, удалили или переписали в файле.`)}</p>;
  } else if (isEditing) {
    body = <CardForm key={card.id} card={card} board={board} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />;
  } else {
    body = (
      <CardView
        key={card.id}
        card={card}
        board={board}
        meta={meta}
        git={git}
        trashing={trashing === card.id}
        onTrashClose={() => setTrashing(null)}
        refused={refused?.id === card.id ? refused.message : null}
      />
    );
  }

  return (
    <CtbServicePanel
      title={title}
      ariaLabel={t('Card window', 'Окно карточки')}
      geometry={geometry}
      minWidth={PANEL_MIN}
      maxWidth={PANEL_MAX}
      onGeometryChange={place}
      onClose={close}
      closeLabel={t('Close the card', 'Закрыть карточку')}
      headActions={
        card !== null && !isEditing && mayChange(can, card) ? (
          <>
            {ACCEPTED_STAGES.includes(card.stage) ? (
              <CtbIconButton
                icon="archive"
                label={t('To the archive', 'В архив')}
                isDisabled={saving}
                onPress={() => void shelveCard(card.id, 'archive', null).then((r) => setRefused(r.ok ? null : { id: card.id, message: r.message ?? t('Not archived.', 'Не убрано в архив.') }))}
              />
            ) : null}
            <CtbIconButton icon="delete" label={t('To the trash', 'В корзину')} isDisabled={saving} onPress={() => setTrashing((t) => (t === card.id ? null : card.id))} />
            <CtbIconButton icon="edit" label={t('Edit the card', 'Править карточку')} onPress={() => {
              setTrashing(null);
              setEditing(card.id);
            }} />
          </>
        ) : null
      }
    >
      {body}
    </CtbServicePanel>
  );
}

/** What was got on a criterion and by whom; who is to check an open one, when they differ (`apart`). Nothing to say means no line. */
function CriterionNote({ criterion: c, apart }: { readonly criterion: Criterion; readonly apart: boolean }) {
  const who = c.checked_by === undefined ? null : c.checked_by === null ? t('a person', 'человек') : c.checked_by || t('an agent without a name', 'агент без имени');
  const parts = [
    c.failed ? t('does not hold', 'не выполнен') : null,
    c.result ?? null,
    who === null ? null : c.done || c.failed ? t(`checked by ${who}`, `проверил: ${who}`) : t(`written by ${who}`, `записал: ${who}`),
    apart && !c.done && c.check_by !== undefined ? t(`to be checked by: ${checkerTitle(c.check_by).toLowerCase()}`, `проверяет: ${checkerTitle(c.check_by).toLowerCase()}`) : null,
  ].filter((x) => x !== null);
  return parts.length === 0 ? null : (
    <p className={styles.criterionNote} data-kanban-criterion-note="">
      {parts.join(' · ')}
    </p>
  );
}

interface CardViewProps {
  readonly card: Card;
  readonly board: Board;
  readonly meta: BoardMeta | null;
  readonly git: GitView | null;
  /** The "why not" form is open; the trash icon in the header opens it. */
  readonly trashing: boolean;
  readonly onTrashClose: () => void;
  /** A refused action from the header (to the archive). */
  readonly refused: string | null;
}

function CardView({ card, board, meta, git, trashing, onTrashClose, refused }: CardViewProps) {
  const { moveCard, updateCard, shelveCard, freeCard, openDialog, openTimeline, claims, pulls, saving, economics, economicsError, can } = useKanban();
  const mine = mayChange(can, card);
  const [error, setError] = useState<string | null>(null);
  /** The answer to a decision stands by its buttons, which are above the facts. */
  const [undecided, setUndecided] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const accepted = ACCEPTED_STAGES.includes(card.stage);
  // Cards accepted before 0.10.0: an agent could only claim that these words were said, and whoever said them sees the claim here.
  const said = accepted ? acceptedOnWord(card) : null;
  const returns = returnsOf(card);
  const explained = returns.filter((r) => r.reason !== undefined);
  const docsExist = meta?.pdlc_dirs.includes(card.id) ?? false;
  const report = (r: { ok: boolean; message: string | null }) => setError(r.ok ? null : r.message);

  const stageItems = STAGES.map((s) => {
    const refusal = s.id === card.stage ? null : whyNot(board, card, s.id, can);
    return { id: s.id, label: refusal ? `${s.title} - ${t('closed', 'закрыто')}` : s.title, isDisabled: refusal !== null, hint: refusal ?? s.hint };
  });
  const done = card.criteria.filter((c) => c.done).length;
  const held = claims[card.id];
  const requests = pulls?.cards[card.id] ?? [];
  const milestone = milestoneOf(board, card.milestone);
  const fixedBy = [...board.cards, ...board.archive].filter((c) => c.fixes === card.id).map((c) => c.id);

  return (
    <div className={styles.panel} data-kanban-panel={card.id}>
      <header className={styles.viewHead}>
        <h2 className={styles.viewTitle}>{card.title}</h2>
        <QuestionBlock card={card} />
        <DecisionBar card={card} board={board} onAnswer={(r) => setUndecided(r.ok ? null : r.message)} />
        {undecided ? (
          <p className={styles.dialogError} role="alert" data-kanban-undecided="">
            {undecided}
          </p>
        ) : null}

        {/* The facts, in the order of the form: where the work is and what is next, then the short ones in pairs, then its links. */}
        <table className={`${styles.grid} ${styles.sheet}`} aria-label={t('Card', 'Карточка')}>
          <colgroup>
            <col className={styles.sheetLabel} />
            <col />
            <col className={styles.sheetLabel} />
            <col />
          </colgroup>
          <tbody>
            <tr>
              <th scope="row">{t('Stage', 'Стадия')}</th>
              <td colSpan={3}>
                <span className={styles.stageCell}>
                  <span className={styles.stagePick}>
                  <CtbSelect
                    label={t('Stage', 'Стадия')}
                    labelHidden
                    variant="toolbar"
                    items={stageItems}
                    selectedKey={card.stage}
                    isDisabled={saving || !mine}
                    onSelectionChange={(key) => {
                      if (key !== card.stage) void moveCard(card.id, key as StageId, null).then(report);
                    }}
                  />
                  </span>
                  <span className={styles.factNote}>{t(`in stage for ${inStage(card)}`, `в стадии ${inStage(card)}`)}</span>
                </span>
              </td>
            </tr>
            {held ? (
              <tr data-kanban-held="">
                <th scope="row">{t('At work', 'В работе у')}</th>
                <td colSpan={3}>
                  <span className={styles.stageCell}>
                    <span>{holderName(held)}</span>
                    <span className={styles.factNote}>{t(`last active ${ago(held.last_write)}`, `последнее действие ${ago(held.last_write)}`)}</span>
                    {can.write ? (
                      <CtbButton variant="quiet" size="sm" isDisabled={saving} onPress={() => void freeCard(card.id).then(report)}>
                        {t('Free the card', 'Освободить')}
                      </CtbButton>
                    ) : null}
                  </span>
                </td>
              </tr>
            ) : null}
            {requests.length > 0 || (pulls?.problem && card.stage === 'verify') ? (
              <tr data-kanban-pulls="">
                <th scope="row">Pull request</th>
                <td colSpan={3}>
                  <ul className={styles.pullList}>
                    {requests.map((p) => (
                      <li key={p.number}>
                        <a href={p.url} target="_blank" rel="noopener noreferrer" title={p.title ?? undefined}>
                          #{p.number}
                        </a>{' '}
                        <span className={pullTrouble(p) ? undefined : styles.factNote} data-trouble={pullTrouble(p) ? '' : undefined}>
                          {pullWords(p)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {pulls?.problem ? <span className={styles.factNote} data-kanban-pulls-problem="">{pulls.problem}</span> : null}
                </td>
              </tr>
            ) : null}
            {card.state ? (
              <tr data-prose="">
                <th scope="row">{t('State', 'Состояние')}</th>
                <td colSpan={3}>
                  <Points text={card.state} />
                </td>
              </tr>
            ) : null}
            {card.next ? (
              <tr data-prose="">
                <th scope="row">{t('Next', 'Что дальше')}</th>
                <td colSpan={3}>
                  <Points text={card.next} />
                </td>
              </tr>
            ) : null}
            {decisionsOf(card).length === 0 ? null : (
              <tr data-prose="">
                <th scope="row">{t('Decided', 'Решили')}</th>
                <td colSpan={3}>
                  <Decisions card={card} />
                </td>
              </tr>
            )}
            {ownDecisionsOf(card).length === 0 ? null : (
              <tr data-prose="">
                <th scope="row">{t('Agent decided', 'Агент решил')}</th>
                <td colSpan={3}>
                  <OwnDecisions card={card} />
                </td>
              </tr>
            )}
            {returns.length === 0 ? null : (
              <tr data-prose="" data-kanban-returns="">
                <th scope="row">{t('Sent back', 'Возвращали')}</th>
                <td colSpan={3}>
                  <ul className={styles.pullList}>
                    {explained.map((r) => (
                      <li key={r.at + r.to}>
                        {r.reason} <span className={styles.factNote}>{formatDate(r.at.slice(0, 10))}</span>
                      </li>
                    ))}
                    {returns.length > explained.length ? (
                      <li className={styles.factNote}>
                        {t('without a reason', 'без причины')}: {returns.length - explained.length}
                      </li>
                    ) : null}
                  </ul>
                </td>
              </tr>
            )}
            {card.former_criteria?.length ? (
              <tr data-prose="">
                <th scope="row">{t('Former criteria', 'Прежние критерии')}</th>
                <td colSpan={3}>
                  <FormerCriteria card={card} />
                </td>
              </tr>
            ) : null}
            <tr data-pair="">
              <th scope="row">{t('Task size', 'Размер задачи')}</th>
              <td>{trackTitle(card.track)}</td>
              <th scope="row">{t('Data class', 'Класс данных')}</th>
              <td data-tone={SENSITIVE_DATA_CLASSES.includes(card.data_class) ? 'warning' : undefined}>{dataClassTitle(card.data_class)}</td>
            </tr>
            <tr data-pair="">
              <th scope="row">{t('Section', 'Раздел')}</th>
              <td>{card.section || <span className={styles.factNote}>-</span>}</td>
              <th scope="row">{t('Date', 'Дата')}</th>
              <td>{formatDate(card.date)}</td>
            </tr>
            {milestone === undefined ? null : (
              <tr data-kanban-milestone={milestone.id}>
                <th scope="row">{t('Milestone', 'Точка')}</th>
                <td colSpan={3}>
                  <button
                    type="button"
                    className={styles.shelfNamed}
                    onClick={() => {
                      // The window would stand over the scale it leads to.
                      if (openDialog(null)) openTimeline(milestone.id);
                    }}
                  >
                    {milestone.title}
                  </button>{' '}
                  <span className={styles.factNote}>{milestoneDay(milestone)}</span>
                </td>
              </tr>
            )}
            <tr data-pair="">
              <th scope="row">{t('Who accepts', 'Кто принимает')}</th>
              <td colSpan={docsExist ? undefined : 3}>{card.ok_owner || <span className={styles.factNote}>-</span>}</td>
              {docsExist ? (
                <>
                  <th scope="row">{t('Documents', 'Документы')}</th>
                  <td>{card.docs}</td>
                </>
              ) : null}
            </tr>
            {card.fixes ? (
              <tr data-kanban-fixes="">
                <th scope="row">{t('Fixes', 'Что исправляет')}</th>
                <td colSpan={3}>
                  <Inline text={card.fixes} />
                </td>
              </tr>
            ) : null}
            {fixedBy.length > 0 ? (
              <tr data-kanban-fixed-by="">
                <th scope="row">{t('Fixed in', 'Исправления')}</th>
                <td colSpan={3}>
                  <Inline text={fixedBy.join(', ')} />
                </td>
              </tr>
            ) : null}
            {said === null ? null : (
              <tr data-prose="" data-kanban-accepted-word="">
                <th scope="row">{t('Accepted by an agent, quoting', 'Принял агент, со слов')}</th>
                <td colSpan={3}>{said}</td>
              </tr>
            )}
            {card.source ? (
              <tr>
                <th scope="row">{t('Imported from', 'Перенесена из')}</th>
                <td colSpan={3}>
                  {card.source.system}: {card.source.ref}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>

        {trashing ? (
          <form
            className={styles.trashForm}
            onSubmit={(e) => {
              e.preventDefault();
              void shelveCard(card.id, 'trash', reason).then(report);
            }}
          >
            <CtbTextField label={t('Why it is not being done', 'Почему не делаем')} description={t('One line. It stays with the card in the trash.', 'Одна строка - она останется рядом с карточкой в корзине.')} value={reason} onChange={setReason} />
            <div className={styles.shelfActions}>
              <CtbButton variant="destructive" size="sm" type="submit" isDisabled={reason.trim() === '' || saving}>
                {t('Move to the trash', 'Убрать в корзину')}
              </CtbButton>
              <CtbButton variant="quiet" size="sm" onPress={onTrashClose}>
                {t('Cancel', 'Отмена')}
              </CtbButton>
            </div>
          </form>
        ) : null}
        {error ?? refused ? (
          <p className={styles.dialogError} role="alert">
            {error ?? refused}
          </p>
        ) : null}
      </header>

      {/* Acceptance criteria stand out: the card moves on and is accepted by them. */}
      <section className={styles.criteriaBlock} aria-label={t('Acceptance criteria', 'Критерии приёмки')} data-complete={hasCriteria(card) && done === card.criteria.length ? '' : undefined}>
        <h3 className={styles.criteriaHead}>
          <span className={styles.recordHeadMain}>{t('Acceptance criteria', 'Критерии приёмки')}</span>
          {hasCriteria(card) ? (
            <span className={styles.criteriaCount}>
              {t(`${done} of ${card.criteria.length}`, `${done} из ${card.criteria.length}`)}
            </span>
          ) : null}
        </h3>
        {hasCriteria(card) ? (
          <div className={styles.criteriaList}>
            {card.criteria.map((c, i) => (
              <div key={i} className={styles.criterionView} data-failed={c.failed ? '' : undefined}>
                <CtbCheckbox
                  isSelected={c.done}
                  isDisabled={saving || !mine}
                  // Only the marks are sent: the old result does not stay under a new mark.
                  onChange={(next) => void updateCard(card.id, { criteria: card.criteria.map((x, j) => ({ text: x.text, done: j === i ? next : x.done })) }).then(report)}
                >
                  {c.text}
                </CtbCheckbox>
                <CriterionNote criterion={c} apart={card.criteria.some((x) => x.check_by !== c.check_by)} />
              </div>
            ))}
            {accepted || !mine ? null : <CheckerRow card={card} onAnswer={report} />}
          </div>
        ) : (
          <p className={styles.gateNote}>{t('No criteria, so the card will not leave Inbox. Add them with the pencil above.', 'Критериев нет - карточка не уйдёт дальше Inbox. Добавить - карандашом вверху окна.')}</p>
        )}
      </section>

      <HandOverBlock key={`hand-over-${card.id}`} card={card} />

      {can.costs ? <EconomicsBlock data={economics?.cards.find((c) => c.id === card.id) ?? null} config={economics?.config ?? null} counted={(economics?.ledger_updated_at ?? '') !== ''} error={economicsError} /> : null}

      {accepted && git && can.folder ? <CommitBlock key={card.id} id={card.id} commit={git.cards[card.id] ?? { kind: 'none', reason: t('git was not read.', 'git не прочитан.') }} /> : null}

      {/* The task record in sections; an empty one is not shown. */}
      {card.record ? (
        <section className={styles.viewSection} aria-label={t('Description', 'Описание')}>
          <h3 className={styles.recordHead}>
            <span className={styles.recordHeadMain}>{t('Description', 'Описание')}</span>
          </h3>
          <RecordView text={card.record} />
        </section>
      ) : (
        <MissingText card={card} />
      )}
    </div>
  );
}
