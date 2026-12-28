// The page "Waiting for you": on the left everything that waits for the person, on the right the decision. After a decision the next one opens by itself.
// Calm work of one project is one line of the list, and is accepted with one press (TogetherPane.tsx). What was decided stays at the bottom of the list, in grey, while the page is open; what nobody has told the agent yet stays longer, as long as the tab
// lives, because the board does not wake agents. On a phone there is one list, and a line of it opens over the whole screen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { CtbButton, CtbEmptyState, CtbIconButton, CtbLoadingState, CtbSelect } from '../../design-system';
import { lineKey } from '../../domain/waiting';
import type { Unheard, WaitingLine } from '../../domain/waiting';
import { t } from '../../i18n';
import type { Answered } from '../QuestionBlock';
import type { TogetherResult } from '../KanbanProvider';
import { agentName } from '../whoDid';
import { QueuePane } from './QueuePane';
import { Reading, SettledPane, TogetherPane } from './TogetherPane';
import { aloneSaid, apartFor, apartOf, decidedWord, decisionOn, groupRow, isOne, isUntold, nextAfter, rowWord, rowsOf, sectionsOf, settledRow, stillWaits, waited } from './lines';
import type { Apart, Decided, Row } from './lines';
import { keep, setApart, useApart, useKept } from './kept';
import { lineHere, useBack } from './useBack';
import styles from './Queue.module.css';

/** The same width as in the styles: less than this has no room for a list and a card side by side. */
const NARROW = '(max-width: 56rem)';
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const look = () => setNarrow(query.matches);
    look();
    query.addEventListener('change', look);
    return () => query.removeEventListener('change', look);
  }, []);
  return narrow;
}

/** A list of several projects: every line says which one it is of, and the list can be narrowed down to one. */
export interface ManyProjects {
  readonly names: readonly string[];
  readonly chosen: string | null;
  readonly onChoose: (project: string | null) => void;
  readonly tile: (project: string) => ReactNode;
}

export interface QueueProps {
  /** Whose list it is: what the person has not told the agents yet is kept under this name. */
  readonly of: string;
  /** `null`: not read yet. */
  readonly lines: readonly WaitingLine[] | null;
  /** What the person has decided and no agent knows of yet; `null`: nobody can say. */
  readonly unheard: readonly Unheard[] | null;
  readonly trouble: string | null;
  /** When both were asked for, by the clock of this computer. Left out where it is the open board itself, which knows of every decision at once. */
  readonly asOf?: number;
  /** The line that opens first, by its key: the person has pressed it on another page. */
  readonly start?: string | null;
  readonly many?: ManyProjects;
  /** Puts the board of the project around what is opened from it: a decision goes through that board, with its rights and its confirmation. */
  readonly around: (project: string, children: ReactNode) => ReactNode;
  /** The board of a project goes away with its last line, and with it a card that is being edited over the page. `false`: it stays, and says why. */
  readonly mayLeave?: () => boolean;
  /** The board knows something else about the open line than the list does: read the list again. */
  readonly onDiffer?: () => void;
  /** To the card on its board, or to the milestone on its timeline. */
  readonly onOpen: (line: WaitingLine) => void;
  /** An arrow before the title, where the page has no other way back. */
  readonly onBack?: () => void;
}

const ALL = '';
const ALWAYS = () => true;
const is = (a: WaitingLine | null, b: WaitingLine): boolean => a !== null && lineKey(a) === lineKey(b);
const NOBODY: readonly string[] = [];

export function Queue({ of, lines, unheard, trouble, asOf = Infinity, start = null, many, around, mayLeave = ALWAYS, onDiffer, onOpen, onBack }: QueueProps) {
  const narrow = useNarrow();
  const decided = useKept(of, unheard, asOf);
  const apart = useApart(of);
  const [open, setOpen] = useState<Row | null>(null);
  /** The group whose list, or one of whose cards, is open: the cards it had when it was opened. More may come meanwhile, and nobody has read those. */
  const [group, setGroup] = useState<Row | null>(null);
  /** What the person leaves out of the press, by the keys of the lines. */
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const openNow = useRef(open);
  openNow.current = open;
  // The page is closed: an answer that comes now opens nothing.
  useEffect(() => () => void (openNow.current = null), []);
  /** How many times something was opened: each time the focus goes there. */
  const [opened, setOpened] = useState(0);
  const chosen = many?.chosen ?? null;
  const all = useMemo(() => (lines === null ? null : stillWaits(lines, decided, asOf)), [lines, decided, asOf]);
  const waiting = useMemo(() => (all === null || chosen === null ? all : all.filter((l) => l.project === chosen)), [all, chosen]);
  const rows = useMemo(() => rowsOf(waiting ?? [], apart), [apart, waiting]);
  /** Of an earlier visit, only what nobody has told the agent. */
  const since = useRef(Date.now());
  // What came back after a decision waits anew, and is not among the decided ones any more.
  const over = decided.filter((d) => (d.at >= since.current || isUntold(d)) && (chosen === null || d.line.project === chosen) && !waiting?.some((l) => is(l, d.line)));

  const page = useRef<HTMLDivElement>(null);
  /** The line the person comes from, and how far the list was scrolled when it was opened: on a phone the list is drawn anew. */
  const from = useRef<{ readonly line: string | null; readonly scrolled: number }>({ line: null, scrolled: 0 });
  const put = useCallback((line: Row | null) => {
    const [now, list] = [openNow.current, page.current?.querySelector('[data-queue-list]')];
    from.current = { line: now === null ? null : lineKey(now), scrolled: list?.scrollTop ?? from.current.scrolled };
    setOpen(line);
    setGroup((was) => (line === null ? null : line.members !== undefined ? line : was?.members?.some((l) => is(l, line)) ? was : null));
    setOpened((n) => n + 1);
  }, []);
  /** Whoever goes on by the keyboard, or listens to the page, begins with the title of what has opened, and in the list with the line they have left. */
  useEffect(() => {
    const at = (place: string) => page.current?.querySelector<HTMLElement>(place) ?? null;
    const [title, list, { line, scrolled }] = [at('[data-queue-title]'), at('[data-queue-list]'), from.current];
    if (title !== null) return title.focus({ preventScroll: true });
    if (list !== null) list.scrollTop = scrolled;
    const left = line === null ? null : at(`[data-queue-line="${CSS.escape(line)}"]`);
    if (left !== null) left.focus();
    else list?.focus({ preventScroll: true });
  }, [opened]);
  /** The board of the open line is asked before it goes away. */
  const mayGo = (to: WaitingLine | null): boolean => openNow.current === null || openNow.current.project === to?.project || mayLeave();
  const back = useBack((key) => {
    const now = openNow.current;
    if (key === (now === null ? null : lineKey(now))) return;
    const line = key === null ? null : ([...rows, ...(waiting ?? []), ...decided.map((d) => d.line)].find((l) => lineKey(l) === key) ?? null);
    if (now !== null && !mayGo(line)) back.enter(lineKey(now), true);
    else put(line);
  });
  // A phone is turned, or a window is made narrower, with a line open: from now on it lies over the list.
  useEffect(() => {
    if (narrow && openNow.current !== null) back.enter(lineKey(openNow.current), lineHere() === null);
  }, [back, narrow]);
  const show = (line: Row | null) => {
    if (!mayGo(line) || (line === null && back.leave())) return;
    if (line !== null && narrow) back.enter(lineKey(line), openNow.current === null);
    put(line);
  };
  // With room for both, the first line is open at once. On a phone the person chooses from the list, unless they have done so already.
  const asked = useRef(start ?? lineHere());
  useEffect(() => {
    if (open !== null || waiting === null) return;
    const untold = decided.filter(isUntold).map((d) => d.line);
    const first = [...rows, ...waiting, ...untold].find((l) => lineKey(l) === asked.current) ?? (narrow ? undefined : rows[0]);
    if (waiting.length > 0 || first !== undefined) asked.current = null;
    if (first !== undefined) put(first);
  }, [decided, narrow, open, rows, waiting, put]);
  // The list was narrowed down to another project: what is open is not in it.
  useEffect(() => {
    setOpen((now) => (now !== null && chosen !== null && now.project !== chosen ? null : now));
  }, [chosen]);

  // An answer may take its time. Whoever has gone on to another line meanwhile stays there.
  const goOn = (after: Decided) => {
    if (is(openNow.current, after.line)) show([...rows, ...(waiting ?? [])].find((l) => is(after.next, l)) ?? rows[0] ?? null);
  };
  const decide = (line: WaitingLine, what: Decided['what'], words: string | null, saved?: string) => {
    const next = nextAfter(rows, line);
    keep(of, (was) => [{ line, what, words, told: false, next, at: Date.now(), saved }, ...was.filter((d) => !is(d.line, line))]);
    // With something to say to the agent the page waits until the words are taken along.
    if (words === null && is(openNow.current, line)) show(next);
  };
  /** One press on the list of a group: what was accepted, what the person has left out, and what the board has left because it is not what they have read. */
  const decideTogether = (row: Row, { accepted, stayed }: TogetherResult) => {
    const mine = row.members ?? [];
    const lineOf = (id: string) => mine.find((l) => l.id === id);
    const cards = accepted.flatMap((id) => lineOf(id) ?? []);
    const left = stayed.flatMap(({ id, why, words }) => {
      const line = lineOf(id);
      return line === undefined ? [] : [{ line, why, words }];
    });
    setApart(of, new Map([
      ...mine.filter((l) => out.has(lineKey(l))).map((l): [string, Apart] => [lineKey(l), { why: 'you', words: null, since: l.since }]),
      ...left.filter((x) => x.why !== 'gone').map(({ line, why, words }): [string, Apart] => [lineKey(line), { why: apartFor(why), words: why === 'changed' && words !== '' ? words : null, since: line.since }]),
    ]));
    setOut(new Set());
    if (cards.length === 0) return;
    const waits = left.find((x) => x.why !== 'gone')?.line ?? null;
    const done: Decided = {
      line: settledRow(cards), what: 'accepted', words: null, told: false, next: waits, at: Date.now(), cards,
      stayed: left.map(({ line, why, words }) => ({ line, words: why === 'changed' ? `${words === '' ? t('It has changed while you were reading.', 'Пока вы читали, её изменили.') : t(`Changed while you were reading: ${words}.`, `Пока вы читали, изменилось: ${words}.`)} ${t('It waits for you by itself.', 'Она ждёт вас отдельно.')}` : words })),
    };
    keep(of, (was) => [done, ...was.filter((d) => !is(d.line, done.line))]);
    if (is(openNow.current, row)) show(done.line);
  };
  const tell = (d: Decided) => keep(of, (was) => was.map((x) => (is(x.line, d.line) ? { ...x, told: true } : x)));
  /** A question may be answered inside its card, which stays open. Its own line is decided with that. */
  const answeredInside = (card: WaitingLine, { question, words, told, saved }: Answered) => {
    const same = (l: WaitingLine) => l.project === card.project && l.id === card.id && l.question === question;
    const line = waiting?.find(same) ?? decided.find((d) => same(d.line))?.line;
    if (line !== undefined) keep(of, (was) => [{ line, what: 'answered', words, told, next: null, at: Date.now(), saved }, ...was.filter((d) => !same(d.line))]);
  };

  // Fresh words about the same line while it waits. Decided, it stays as it was then: another agent may have had it since it was opened.
  const isWaiting = (line: WaitingLine): boolean => waiting?.some((l) => is(line, l)) === true;
  const fresh = (line: WaitingLine): WaitingLine | undefined => waiting?.find((l) => is(line, l));
  const shown: Row | null = open === null || open.members !== undefined ? open : (fresh(open) ?? decided.find((d) => is(open, d.line))?.line ?? open);
  /** The cards of the open group that still wait, as the list knows them now. */
  const members = shown?.members?.flatMap((l) => fresh(l) ?? []) ?? null;
  const done = shown === null || members !== null || isWaiting(shown) ? null : decisionOn(decided, shown);
  const gone = shown !== null && waiting !== null && done === null && (members === null ? !isWaiting(shown) : members.length === 0);
  const reading = useMemo(() => group?.members?.map((l) => l.id) ?? NOBODY, [group]);
  /** Calm work of the same project that was not there when the list of the group was opened. */
  const more = members === null || shown === null ? [] : (rows.find((r) => r.members !== undefined && r.project === shown.project)?.members ?? []).filter((l) => !shown.members?.some((x) => is(x, l)));
  /** How many are left of the group that the open card is one of. */
  const inGroup = shown === null || shown.members !== undefined || !group?.members?.some((l) => is(shown, l)) ? 0 : group.members.filter(isWaiting).length;

  /** Up and down through the list, as in any other one. */
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-queue-line]')];
    const to = rows[rows.indexOf(document.activeElement as HTMLElement) + step];
    if (to === undefined) return;
    e.preventDefault();
    to.focus();
  };
  // Narrowed down to one project, the lines do not repeat its name.
  const named = many !== undefined && chosen === null;
  const row = (line: Row, word: string, tone: string | undefined) => (
    <li key={lineKey(line)}>
      <button type="button" className={styles.line} aria-current={is(shown, line) || line.members?.some((l) => is(shown, l)) ? 'true' : undefined} data-queue-line={lineKey(line)} data-many={named ? '' : undefined} title={line.title} onClick={() => show(line)}>
        {named ? many.tile(line.project) : null}
        <span className={styles.lineOf}>{named ? line.project : isOne(line) ? line.id : null}</span>
        <span className={styles.lineTitle}>{line.title}</span>
        <span className={styles.lineAgent}>{line.agent === null ? null : agentName(line.agent)}</span>
        <span className={styles.lineWord} data-tone={tone}>
          {word}
        </span>
      </button>
    </li>
  );
  const total = waiting?.length ?? 0;
  const elsewhere = (all?.length ?? 0) - total;
  const list = (
    <nav className={styles.list} aria-label={t('Waiting for you', 'Ждут вас')} tabIndex={-1} data-queue-list="" onKeyDown={onKey}>
      <header className={styles.listHead}>
        {onBack ? <CtbIconButton icon="chevron-left" label={t('Back to the board', 'Назад к доске')} onPress={onBack} data-queue-back="" /> : null}
        <h1>
          {t('Waiting for you', 'Ждут вас')} {waiting === null ? null : <span>{total}</span>}
        </h1>
        {many && many.names.length > 1 ? (
          <CtbSelect
            label={t('Project', 'Проект')}
            labelHidden
            variant="toolbar"
            items={[{ id: ALL, label: t('All projects', 'Все проекты') }, ...many.names.map((name) => ({ id: name, label: name }))]}
            selectedKey={chosen ?? ALL}
            onSelectionChange={(name) => many.onChoose(name === ALL ? null : name)}
          />
        ) : null}
      </header>
      {trouble === null ? null : (
        <p className={styles.trouble} role="alert">
          {trouble}
        </p>
      )}
      {sectionsOf(rows).map((s) => (
        <section key={s.id} aria-label={s.title}>
          <h2 className={styles.group}>
            {s.title} <span>{s.count}</span>
          </h2>
          <ul>
            {s.rows.map((r) => {
              const { word, tone } = rowWord(r, apart);
              return row(r, word, tone);
            })}
          </ul>
        </section>
      ))}
      {over.length === 0 ? null : (
        <section aria-label={t('Decided', 'Уже решено')} className={styles.over}>
          <h2 className={styles.group}>
            {t('Decided', 'Уже решено')} <span>{over.reduce((n, d) => n + (d.cards?.length ?? 1), 0)}</span>
          </h2>
          <ul>{over.map((d) => row(d.line, decidedWord(d), isUntold(d) ? 'tell' : undefined))}</ul>
        </section>
      )}
    </nav>
  );
  const [solved, calm] = chosen === null ? [t('Everything is decided', 'Всё решено'), t('Nothing waits for you', 'Вас ничего не ждёт')] : [t(`Everything in ${chosen} is decided`, `В проекте ${chosen} всё решено`), t(`Nothing in ${chosen} waits for you`, `В проекте ${chosen} вас ничего не ждёт`)];
  const others = (
    <CtbButton variant="secondary" onPress={() => many?.onChoose(null)} data-queue-others={elsewhere}>
      {t(`In other projects: ${elsewhere}`, `В других проектах: ${elsewhere}`)}
    </CtbButton>
  );
  const nothing = <CtbEmptyState icon="check" title={over.length > 0 ? solved : calm} action={elsewhere > 0 ? others : undefined} />;
  if (waiting === null) return <div className={styles.page}>{trouble === null ? <CtbLoadingState label={t('Reading the list…', 'Читаю список…')} /> : list}</div>;
  const one = shown !== null && isOne(shown);
  const lastOne = total + elsewhere === 0;
  const waitsFor = done !== null || gone || shown === null || shown.since === null ? null : waited(shown.since);
  const onNext = () => (done === null ? show(rows[0] ?? null) : goOn(done));
  const said = shown === null ? null : apartOf(apart, shown);
  const inside = (line: Row): ReactNode => {
    if (members !== null && members.length > 0) {
      return (
        <TogetherPane
          key={`${line.project} ${opened}`}
          lines={members}
          out={out}
          onPick={(l, on) => setOut((was) => new Set(on ? [...was].filter((k) => k !== lineKey(l)) : [...was, lineKey(l)]))}
          onLook={show}
          more={more.length}
          onMore={() => show(groupRow([...members, ...more]))}
          onDone={(r) => decideTogether(line, r)}
        />
      );
    }
    if (done?.cards !== undefined) return <SettledPane key={lineKey(line)} decided={done} onLook={show} next={lastOne ? null : onNext} />;
    return (
      <QueuePane
        key={lineKey(line)}
        line={line}
        alone={line.waits === 'ready' ? aloneSaid(said?.why ?? line.alone ?? null, said?.words ?? null) : null}
        decided={done}
        gone={gone}
        last={lastOne}
        onDecided={(what, words, saved) => decide(line, what, words, saved)}
        onAnsweredInside={(what) => answeredInside(line, what)}
        onDiffer={onDiffer}
        onTold={() => {
          if (done === null) return;
          tell(done);
          goOn(done);
        }}
        onNext={onNext}
        onOpen={() => onOpen(line)}
      />
    );
  };
  const pane =
    shown === null || (members !== null && members.length === 0) ? (
      <div className={styles.nothing}>{nothing}</div>
    ) : (
      <section className={styles.pane} aria-label={one ? shown.id : shown.title} data-queue-pane={lineKey(shown)}>
        <header className={styles.paneHead}>
          {narrow ? <CtbIconButton icon="chevron-left" label={t('Back to the list', 'Назад к списку')} onPress={() => show(null)} data-queue-back="" /> : null}
          {many ? many.tile(shown.project) : null}
          {many ? <span className={styles.paneOf}>{shown.project}</span> : null}
          {inGroup > 0 && group !== null ? (
            <CtbButton variant="quiet" size="sm" onPress={() => show(group)} data-queue-group="">
              {t(`To the list of ${inGroup}`, `К списку из ${inGroup}`)}
            </CtbButton>
          ) : null}
          <span className={styles.paneId}>{one && shown.waits !== 'milestone' ? shown.id : null}</span>
          <span className={styles.paneSince}>{waitsFor === null ? null : members === null ? t(`waits ${waitsFor}`, `ждёт ${waitsFor}`) : t(`the first waits ${waitsFor}`, `первая ждёт ${waitsFor}`)}</span>
          {one ? <CtbIconButton icon="external-link" label={t('Open on the board', 'Открыть на доске')} onPress={() => onOpen(shown)} data-queue-open="" /> : null}
        </header>
        {around(
          shown.project,
          <>
            <Reading ids={reading} />
            {inside(shown)}
          </>,
        )}
      </section>
    );
  return (
    <div className={styles.page} ref={page} data-queue={total}>
      {narrow && shown !== null ? null : list}
      {narrow && shown === null ? total === 0 ? <div className={styles.nothing}>{nothing}</div> : null : pane}
    </div>
  );
}
