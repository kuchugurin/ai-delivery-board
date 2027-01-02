// The provider of one project's board. It holds two things:
//
//   1. VIEW STATE: the tab, the filter, the open window, the last refusal. None of it is written to the file;
//   2. THE BOARD FROM THE FILE, exactly as the server returned it. The provider keeps no copy of the rules: the server
//      decides, the page shows. A refused write comes back with the fresh board, so the screen shows what is in the file.
//
// WRITES GO ONE BY ONE. Each carries the file version it was made on. A second write sent before the first answer would
// carry the old version and get 409, so the queue sends the next one after the answer, with the version it brought.
// What agents write to other cards meanwhile does not stand in the way of a person (stale.ts).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from '../api/client';
import type { ActivityReport, BoardMeta, BoardPayload, EconomicsReport, GitView, Held, PullRef, PullsReport } from '../api/client';
import { t } from '../i18n';
import { ACCEPTED_STAGES, isReturn, milestoneOf } from '../domain/board';
import type { Board, Card, CardFields, CardPatch, Milestone, ShelfId, StageId, WipStage } from '../domain/board';
import type { RequirementAct, RequirementTurn } from '../domain/requirements';
import type { ImportedMilestone, PlannedCard, TimelineChange } from '../domain/timeline';
import type { Checked, Stayed, Together } from '../domain/together';
import { lineKey } from '../domain/waiting';
import type { LineAt, WaitingLine } from '../domain/waiting';
import { EVERYTHING } from './abilities';
import type { Abilities } from './abilities';
import { tally } from './digest';
import { newsOf } from './form';
import { lookedAt, newsIn, pullTrouble, seenCode } from './pulls';
import type { Looked } from './pulls';
import { reuse, sameFields } from './reuse';
import { Known, insist, newsFor } from './stale';
import { useToday } from './today';
import { EMPTY_FILTER, matchesFilter, readView } from './view';
import type { KanbanFilter, KanbanView } from './view';

/** A requirement that is about to be changed or dropped. `card`: from the window of this card; `null`: on the tab. */
export interface Turning {
  readonly id: string;
  readonly do: RequirementAct;
  readonly card: string | null;
}
export type KanbanTab = 'board' | 'register' | 'timeline' | 'requirements' | 'economics' | 'activity';

/**
 * The open card window: a new card or one from the board. One at a time. `start` opens it at once on the form or on the
 * question "why not".
 */
export type KanbanDialog =
  | { readonly kind: 'create'; readonly fields?: Partial<CardFields> }
  | { readonly kind: 'edit'; readonly id: string; readonly start?: 'form' | 'trash' }
  | null;

const VIEW_KEY = 'kanban-view';
const NOBODY: ReadonlySet<string> = new Set();
/** How often a page in sight looks whether somebody has written to the board. */
const REFRESH_MS = 30_000;
const seenKey = (tenant: string) => `kanban-seen:${tenant}`;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a convenience, not data */
  }
}

/** A dialog over the board: archive, trash or push. */
export type KanbanShelfView = ShelfId | 'push' | 'import' | null;

/** `accepted` and `stayed` by the numbers of the cards; nothing in either when the board did not answer. */
export interface TogetherResult extends OperationResult, Together {}
export interface OperationResult {
  readonly ok: boolean;
  /** A sentence for the person; `null` means it worked. */
  readonly message: string | null;
  /** What git did, for a commit or a push. */
  readonly said?: string;
  /** When the board wrote it down, by the clock of the board: the time of a return or of an answer on the card. */
  readonly at?: string;
  /** Somebody had written to the board first: this is what is there now. */
  readonly fresh?: Board;
  /** The card has something the person had not seen, and the message says what. Now they know it so. */
  readonly news?: Card;
}

const OK: OperationResult = { ok: true, message: null };
/** The refusal says that somebody has written first. */
const isStale = (e: ApiError): boolean => e.status === 409;
/** A milestone that is gone, or is over: here too somebody was first. */
const isGone = (e: ApiError): boolean => e.code === 'milestone_not_found' || e.code === 'milestone_closed';
const accepts = (from: StageId, to: StageId): boolean => ACCEPTED_STAGES.includes(to) && !ACCEPTED_STAGES.includes(from);

/** A card on its way back: the move waits until the person has said why. */
export interface Returning {
  readonly card: Card;
  readonly to: StageId;
  readonly before: string | null;
  /** The reason is typed where the button was pressed, under the card. Otherwise a window asks for it. */
  readonly here: boolean;
  /** Answers whoever asked for the move. */
  readonly settle: (result: OperationResult) => void;
}

export interface KanbanContextValue {
  readonly tenant: string;
  readonly can: Abilities;
  readonly onBudget: ((asked: string) => void) | undefined;
  readonly onConnect: (() => void) | undefined;
  readonly status: 'loading' | 'ready' | 'error';
  readonly loadError: string | null;
  readonly board: Board | null;
  /** The day it is now, also after midnight. */
  readonly today: string;
  readonly meta: BoardMeta | null;
  readonly git: GitView | null;
  /** Cards an agent is working on right now. */
  readonly claims: Readonly<Record<string, Held>>;
  /** Who has checked the work that is ready (BoardPayload in api/client.ts). */
  readonly checked: Readonly<Record<string, Checked>> | undefined;
  /** Pull requests of the cards. `null` until GitHub has answered. */
  readonly pulls: PullsReport | null;
  readonly saving: boolean;
  /** The last refusal shown outside a window (a drag, a limit). */
  readonly notice: string | null;
  readonly dismissNotice: () => void;
  readonly showNotice: (message: string) => void;

  readonly tab: KanbanTab;
  readonly setTab: (tab: KanbanTab) => void;
  readonly filter: KanbanFilter;
  readonly setFilter: (filter: KanbanFilter) => void;
  readonly visibleCards: readonly Card[];
  /** Grouping and colours. Kept in this browser. */
  readonly view: KanbanView;
  readonly setView: (view: KanbanView) => void;

  readonly dialog: KanbanDialog;
  /** `false`: the window holds unsaved changes, so it stays as it is, and a notice says so. */
  readonly openDialog: (dialog: KanbanDialog) => boolean;
  /** The form in the window says whether it holds something that is not saved. */
  readonly setUnsaved: (unsaved: boolean) => void;
  /** Whether the page may show something else. `false`: the form holds unsaved text, and a notice says so. */
  readonly mayLeave: () => boolean;
  readonly shelfView: KanbanShelfView;
  /** `query` prefills the search of the archive or the trash (the number of a card opened by a link). */
  readonly openShelfView: (view: KanbanShelfView, query?: string) => void;
  readonly shelfQuery: string;
  /**
   * Open a card by its number: from the board, its window; from the archive or the trash, their dialog searched by the
   * number; if there is none, a notice.
   */
  readonly openCardRef: (id: string) => void;
  /** The same for a card of any project; another project opens with it. */
  readonly openCardOf: (project: string, id: string) => void;
  /** Projects in the root: a card number of another project becomes a link only if that project exists. */
  readonly projects: readonly string[];

  readonly reload: () => void;
  /** Only the title is needed; the server fills in the rest. */
  /** Cards from a file and the milestones they come into, all of it or nothing. */
  readonly importPlan: (cards: readonly PlannedCard[], milestones: readonly ImportedMilestone[]) => Promise<OperationResult>;
  readonly createCard: (fields: CardPatch & Pick<CardFields, 'title'>) => Promise<OperationResult>;
  /** `reason` is needed when the patch sends the card back (isReturn). */
  readonly updateCard: (id: string, patch: CardPatch, reason?: string) => Promise<OperationResult>;
  /** A return first asks the person for the reason, in a window or `here`, where they are; giving up on it is not a failure. */
  readonly moveCard: (id: string, stage: StageId, beforeId: string | null, here?: boolean) => Promise<OperationResult>;
  readonly returning: Returning | null;
  /** The reason, or `null` to leave the card where it is. */
  readonly answerReturn: (reason: string | null) => Promise<OperationResult>;
  readonly deleteCard: (id: string) => Promise<OperationResult>;
  readonly setWip: (stage: WipStage, limit: number) => Promise<OperationResult>;
  /**
   * Milestones, their dates and a pause of the project (timeline.ts). `milestone` is the one it was about. `shown`: the version of the board the person
   * decides by, where it is not the one on the page.
   */
  readonly changeTimeline: (change: TimelineChange, shown?: number) => Promise<OperationResult & { readonly milestone?: Milestone }>;
  /** Change the words of a pinned requirement or drop it (requirements.ts). The words the person had before their eyes go along. */
  readonly turnRequirement: (id: string, turn: RequirementTurn) => Promise<OperationResult>;
  readonly turning: Turning | null;
  readonly askTurn: (turning: Turning | null) => void;
  /** Show the timeline, and one of its milestones when it is named. A project without milestones gets its empty timeline, to begin one. */
  readonly openTimeline: (milestone?: string) => void;
  /** The milestone of a project on the scale of all of them; `here`: what to do first when it is this one. `null`: there is no other project to look at. */
  readonly openTimelineOf: ((project: string, milestone: string, here: () => void) => void) | null;
  /** The milestone that was asked for last; `n` tells one asking from the next. */
  readonly askedMilestone: { readonly id: string; readonly n: number } | null;
  readonly shelveCard: (id: string, shelf: ShelfId, reason: string | null) => Promise<OperationResult>;
  readonly restoreCard: (id: string) => Promise<OperationResult>;
  /** Answer what an agent has asked on the card. */
  readonly answerQuestion: (id: string, question: number, answer: string) => Promise<OperationResult>;
  /** A card is read on the page of what waits, without its window. What it says from now on is what the person decides by. */
  readonly readCard: (id: string | null) => void;
  /** The same for the cards of a group, while the list of it or one of its cards is before the person. Give the same list while it is the same group. */
  readonly readTogether: (ids: readonly string[]) => void;
  /** What has changed on a card that is read, since the person has it before them; `null`: nothing. */
  readonly changedSince: (id: string) => string | null;
  /** Accept these cards with one press. What has changed since they were read stays, and the others are accepted. */
  readonly acceptTogether: (ids: readonly string[]) => Promise<TogetherResult>;
  /** The page "Waiting for you" lies over the board. */
  readonly queueOpen: boolean;
  /** `line`: open at this line of it. */
  readonly showQueue: (on: boolean, line?: LineAt) => void;
  /** The line the page was opened at, by its key. */
  readonly queueAt: string | null;
  readonly waits: Waits | undefined;
  /** Code that came while this card was open: it is not accepted with the card until the person has looked at it. */
  readonly codeNews: (id: string) => readonly PullRef[];
  /** They look at it now. */
  readonly lookAtNews: (id: string) => void;
  /** Accept what has come into the pull request after the card was accepted. */
  readonly acceptCode: (id: string) => Promise<OperationResult>;
  /** Commit an accepted card, with the index and HEAD the window showed. */
  readonly commitCard: (id: string) => Promise<OperationResult>;
  readonly push: () => Promise<OperationResult>;
  /** Take the card away from the agent that holds it: it crashed, or was told to stop. */
  readonly freeCard: (id: string) => Promise<OperationResult>;
  /** Cards found by the search in what was said at their hand-overs. The other tabs look for the same words. */
  readonly saidIn: ReadonlySet<string>;

  /** Actual and forecast spend per card (economics.ts). `null` means not read yet, or that it failed. */
  readonly economics: EconomicsReport | null;
  readonly economicsError: string | null;
  /** Spend is being collected from agent logs. */
  readonly collecting: boolean;
  /** Collect spend from agent logs into every ledger and read the report again. */
  readonly collectUsage: () => Promise<OperationResult>;

  readonly activity: ActivityReport | null;
  readonly activityError: string | null;
  /** The last entry of the log this browser has shown. `null`: the log has not been read yet. */
  readonly seenActivity: number | null;
  readonly markActivitySeen: () => void;
  /** Stories of agents that this browser has not shown yet. */
  readonly unseenActivity: number;
}

const Ctx = createContext<KanbanContextValue | null>(null);

/** The boards on this page: usually one, and a second one over it while the person decides about what waits. */
const OPEN = new Set<{ readonly tenant: string; readonly reload: () => void }>();

const wordsOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Of several requests for the same thing only the last one asked counts: a slow early answer must not land over a newer one. */
function useLatest() {
  const asked = useRef(0);
  return useCallback(<T,>(request: Promise<T>, done: (answer: T) => void, failed: (message: string) => void) => {
    asked.current += 1;
    const mine = asked.current;
    request.then(
      (answer) => (mine === asked.current ? done(answer) : undefined),
      (e: unknown) => (mine === asked.current ? failed(wordsOf(e)) : undefined),
    );
  }, []);
}

export function useKanban(): KanbanContextValue {
  const value = useContext(Ctx);
  if (value === null) throw new Error('useKanban works only inside KanbanProvider');
  return value;
}

export function useKanbanOptional(): KanbanContextValue | null {
  return useContext(Ctx);
}

/** What waits, as the page around the board knows it. `lines`: of all the projects; `null`: not known yet. */
export interface Waits {
  readonly of: string;
  readonly lines: readonly WaitingLine[] | null;
}

export interface KanbanProviderProps {
  readonly tenant: string;
  readonly projects?: readonly string[];
  /** `false`: the session is over and the page is covered. Nothing is read until the person has signed in again. */
  readonly signedIn?: boolean;
  /** The card from the address (`?card=K-...`): opened as soon as the board is read. */
  readonly initialCard?: string | null;
  /** What the person may do here. Give the same object every time. */
  readonly can?: Abilities;
  /** The board was written, so the project list should recount cards. */
  readonly onChanged?: () => void;
  /** The milestone from the address of another project: its timeline is opened as soon as the board is read. */
  readonly initialMilestone?: string | null;
  /** A milestone of another project was asked for. Without it the scale of all the projects is not offered: there is one project, or nowhere to go. */
  readonly onOpenTimeline?: (project: string, milestone: string) => void;
  /** A card of another project was asked for. */
  readonly onOpenCard?: (project: string, id: string) => void;
  /** The limits and the budget are kept on a page of their own: go there with the time that is looked at (Asked in domain/period.ts). */
  readonly onBudget?: (asked: string) => void;
  /** What waits is on a page of its own, with the other projects. */
  readonly onQueue?: (line?: LineAt) => void;
  /** The list of that page, and the name under which it keeps what the person has set aside there: the board then counts by the same list. */
  readonly waits?: Waits;
  /** How to tell an agent about this board is said around it. `made`: how many cards had ever been made on the board that is seen. */
  readonly onConnect?: (made: number) => void;
  readonly children: ReactNode;
}

export function KanbanProvider({ tenant, projects = [], signedIn = true, initialCard = null, initialMilestone = null, can = EVERYTHING, onChanged, onOpenTimeline, onOpenCard, onBudget, onQueue, waits, onConnect, children }: KanbanProviderProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [payload, setPayload] = useState<BoardPayload | null>(null);
  const today = useToday(payload?.zone);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<KanbanTab>(initialMilestone === null ? 'board' : 'timeline');
  const [askedMilestone, setAskedMilestone] = useState<{ readonly id: string; readonly n: number } | null>(initialMilestone === null ? null : { id: initialMilestone, n: 1 });
  const openTimeline = useCallback((id?: string) => {
    if (id !== undefined) setAskedMilestone((was) => ({ id, n: (was?.n ?? 0) + 1 }));
    setTab('timeline');
  }, []);
  const [filter, setFilter] = useState<KanbanFilter>(EMPTY_FILTER);
  const [view, setViewRaw] = useState<KanbanView>(() => readView(stored(VIEW_KEY)));
  const [dialog, setDialog] = useState<KanbanDialog>(null);
  const [returning, setReturning] = useState<Returning | null>(null);
  const [turning, setTurning] = useState<Turning | null>(null);
  const [shelfView, setShelfView] = useState<KanbanShelfView>(null);
  const [shelfQuery, setShelfQuery] = useState('');
  const [economics, setEconomics] = useState<EconomicsReport | null>(null);
  const [economicsError, setEconomicsError] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [pulls, setPulls] = useState<PullsReport | null>(null);
  const [activity, setActivity] = useState<ActivityReport | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [seenActivity, setSeenActivity] = useState<number | null>(null);

  const version = useRef(0);
  /** The last board that came, a moment before the page shows it. */
  const latest = useRef<Board | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Writes answered so far. A read that started before one of them brings back what it has just changed. */
  const answered = useRef(0);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  /** What the page has shown: the version, and who holds which card. An agent takes a card without changing the board, and that is news in the log all the same. */
  const shownNow = useRef('');
  const accept = useCallback((next: BoardPayload) => {
    version.current = next.board.version;
    shownNow.current = JSON.stringify([next.board.version, Object.entries(next.claims).map(([id, { since }]) => `${id} ${since}`).sort()]);
    latest.current = next.board;
    setPayload((was) => (was === null ? next : reuse(was, next)));
    setStatus('ready');
    setLoadError(null);
  }, []);

  // The spend report depends on the board (estimates, stages) and on the ledger, so it is read together with the board.
  const latestEconomics = useLatest();
  const loadEconomics = useCallback(() => {
    latestEconomics(
      api.economics(tenant),
      ({ report }) => {
        setEconomics(report);
        setEconomicsError(null);
      },
      setEconomicsError,
    );
  }, [latestEconomics, tenant]);

  const latestActivity = useLatest();
  const loadActivity = useCallback(() => {
    latestActivity(
      api.activity(tenant),
      ({ activity: next }) => {
        setActivity(next);
        setActivityError(null);
        // The first visit starts the count: everything before it is history, not news. A log shorter than what was seen was
        // started anew.
        const newest = next.entries[0]?.n ?? 0;
        const seen = Number(stored(seenKey(tenant)) ?? NaN);
        if (Number.isInteger(seen) && seen <= newest) setSeenActivity(seen);
        else {
          store(seenKey(tenant), String(newest));
          setSeenActivity(newest);
        }
      },
      setActivityError,
    );
  }, [latestActivity, tenant]);
  const markActivitySeen = useCallback(() => {
    const newest = activity?.entries[0]?.n;
    if (newest === undefined) return;
    store(seenKey(tenant), String(newest));
    setSeenActivity(newest);
  }, [activity, tenant]);
  const setView = useCallback((next: KanbanView) => {
    setViewRaw(next);
    store(VIEW_KEY, JSON.stringify(next));
  }, []);

  // GitHub answers in a second or two, so the board does not wait for it. A failure leaves what was known.
  const latestPulls = useLatest();
  const loadPulls = useCallback(() => {
    latestPulls(api.pulls(tenant), ({ pulls: next }) => setPulls(next), () => undefined);
  }, [latestPulls, tenant]);
  const { folder, costs, pulls: pullsKnown } = can;
  const loadAround = useCallback(() => {
    if (costs) loadEconomics();
    if (pullsKnown) loadPulls();
    loadActivity();
  }, [costs, pullsKnown, loadActivity, loadEconomics, loadPulls]);

  const latestBoard = useLatest();
  /** The board alone. `onNew`: it is not what this page has shown. An older version counts too: git may bring back an old file. */
  const loadBoard = useCallback(
    (onNew?: () => void) => {
      const started = answered.current;
      latestBoard(
        api.board(tenant),
        (next) => {
          // It was asked before a write was answered, so it may not know of that write.
          if (answered.current !== started) return;
          const known = shownNow.current;
          accept(next);
          if (shownNow.current !== known) onNew?.();
        },
        (message) => {
          setStatus((was) => (was === 'ready' ? was : 'error'));
          setLoadError(message);
        },
      );
    },
    [accept, latestBoard, tenant],
  );
  const reload = useCallback(() => {
    loadAround();
    loadBoard();
  }, [loadAround, loadBoard]);

  useEffect(() => {
    if (signedIn) reload();
  }, [reload, signedIn]);

  /* The file may have been changed by hand, by an agent or in another window: read it again on return, and look at it from time
     to time while the page is in sight. */
  useEffect(() => {
    if (!signedIn) return undefined;
    const inSight = () => document.visibilityState === 'visible';
    // A return to the tab is told twice, by the window and by the document.
    let last = 0;
    const onReturn = () => {
      if (!inSight() || Date.now() - last < 1000) return;
      last = Date.now();
      reload();
    };
    // Out of sight only the number on the tab is seen of a folder, and it may be a little late.
    let missed = 0;
    const timer = window.setInterval(() => {
      if (!inSight() && (!folder || ++missed % 4 !== 0)) return;
      loadBoard(() => {
        loadAround();
        onChangedRef.current?.();
      });
      // A server is told by GitHub, and the board itself does not change with it. A folder asks GitHub, and not that often.
      if (pullsKnown && !folder) loadPulls();
    }, REFRESH_MS);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [folder, loadAround, loadBoard, loadPulls, pullsKnown, reload, signedIn]);

  /** `again`: the board has a newer version; whether what was sent still holds on it. */
  const write = useCallback(
    (send: (v: number) => Promise<BoardPayload>, again?: (fresh: Board) => boolean, isNews: (e: ApiError) => boolean = isStale): Promise<OperationResult> => {
      const take = ({ payload: { board, meta, git, claims, zone } }: ApiError): Board | undefined => {
        if (board && meta && git && claims) accept({ board, meta, git, claims, zone });
        return board;
      };
      const run = async (): Promise<OperationResult> => {
        setSaving(true);
        try {
          const next = await insist(() => send(version.current), (e) => {
            const fresh = take(e);
            return fresh !== undefined && again?.(fresh) === true;
          });
          answered.current += 1;
          accept(next);
          loadAround();
          onChangedRef.current?.();
          for (const look of OPEN) if (look.tenant === tenant && look.reload !== reload) look.reload();
          return { ok: true, message: null, said: next.said, at: next.card?.updated_at };
        } catch (e) {
          if (e instanceof ApiError) {
            const board = take(e);
            if (e.code === 'code_changed') loadPulls(); // the person looks at what they had not seen
            return { ok: false, message: e.message, fresh: isNews(e) ? board : undefined };
          }
          return { ok: false, message: wordsOf(e) };
        } finally {
          setSaving(false);
        }
      };
      const next = queue.current.then(run, run);
      queue.current = next;
      return next;
    },
    [accept, loadAround, loadPulls, reload, tenant],
  );
  // The page of what waits has a board of its own, and under it lies the one it was opened from.
  useEffect(() => {
    const mine = { tenant, reload };
    OPEN.add(mine);
    return () => void OPEN.delete(mine);
  }, [reload, tenant]);

  const collectUsage = useCallback(async () => {
    setCollecting(true);
    try {
      const { collected } = await api.collectUsage();
      loadEconomics();
      const broken = collected.sources.filter((s) => s.error).map((s) => `${s.harness}: ${s.error}`);
      return { ok: broken.length === 0, message: broken.length ? t(`Not everything could be read: ${broken.join('; ')}`, `Не всё прочиталось - ${broken.join('; ')}`) : null };
    } catch (e) {
      return { ok: false, message: wordsOf(e) };
    } finally {
      setCollecting(false);
    }
  }, [loadEconomics]);

  const openShelfView = useCallback((view: KanbanShelfView, query = '') => {
    setShelfQuery(query);
    setShelfView(view);
  }, []);

  // The same function on every render, or each change on the page would start the eight seconds of a notice again.
  const dismissNotice = useCallback(() => setNotice(null), []);

  // One window for every card: another card, the trash form or the cross must not throw away what is being typed in it.
  const unsaved = useRef(false);
  const setUnsaved = useCallback((next: boolean) => {
    unsaved.current = next;
  }, []);
  const mayLeave = useCallback((): boolean => {
    if (!unsaved.current) return true;
    setNotice(t('The card window has unsaved changes: save or cancel them first.', 'В окне карточки есть несохранённые изменения: сначала сохраните или отмените их.'));
    return false;
  }, []);
  const openTimelineOf = useMemo(
    () =>
      onOpenTimeline === undefined
        ? null
        : (project: string, id: string, here: () => void) => {
            if (project === tenant) {
              here();
              openTimeline(id);
            } else if (mayLeave()) onOpenTimeline(project, id);
          },
    [mayLeave, onOpenTimeline, openTimeline, tenant],
  );
  // Closing the tab or reloading the page: the browser asks in its own words.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (unsaved.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, []);
  // What the person accepts is what was on the screen when they opened the card. The list of pull requests is read again and again meanwhile. Two cards may be
  // open: the one that is read on the page of what waits, and another one over it, opened by its number.
  const [reading, readCard] = useState<string | null>(null);
  const [group, readTogether] = useState<readonly string[]>([]);
  const inWindow = dialog !== null && dialog.kind === 'edit' ? dialog.id : null;
  const opened = useMemo(() => [...new Set([...group, reading, inWindow])].filter((id) => id !== null), [group, inWindow, reading]);
  const [looked, setLooked] = useState<Looked>({});
  const lookedNow = lookedAt(looked, opened, pulls);
  if (lookedNow !== looked) setLooked(lookedNow);
  const shownCode = useCallback((id: string) => looked[id], [looked]);
  const codeNews = useCallback((id: string) => (looked[id] === undefined ? [] : newsIn(pulls?.cards[id], looked[id])), [looked, pulls]);
  const lookAtNews = useCallback((id: string) => setLooked((now) => (id in now ? { ...now, [id]: seenCode(pulls?.cards[id]) ?? {} } : now)), [pulls]);

  const shownDialog = useRef(dialog);
  shownDialog.current = dialog;
  const openDialog = useCallback((next: KanbanDialog): boolean => {
    const now = shownDialog.current;
    const same = now?.kind === 'edit' && next?.kind === 'edit' ? now.id === next.id && next.start !== 'trash' : now?.kind === 'create' && next?.kind === 'create' && next.fields === undefined;
    if (!same && !mayLeave()) return false;
    setDialog(next);
    return true;
  }, [mayLeave]);

  const [queueOpen, setQueueOpen] = useState(false);
  const [queueAt, setQueueAt] = useState<string | null>(null);
  const showQueue = useCallback((on: boolean, line?: LineAt) => {
    // The window of a card would lie over the page, and what is typed in it must not be lost.
    if (on && !openDialog(null)) return;
    if (on && onQueue !== undefined) return onQueue(line);
    setQueueAt(on && line !== undefined ? lineKey(line) : null);
    setQueueOpen(on);
  }, [onQueue, openDialog]);

  const board = payload?.board ?? null;

  const [known] = useState(() => new Known());
  useEffect(() => known.open(opened, board), [board, known, opened]);
  const wrote = useCallback((id: string, fields: readonly string[]) => known.wrote(id, fields, latest.current), [known]);
  /** The refusal for a person who has not seen something on this card yet. */
  const tell = useCallback(
    (seen: Card | undefined, now: Board | null | undefined): OperationResult | null => {
      const news = seen !== undefined && now ? known.tell(seen, now) : null;
      return news === null ? null : { ok: false, message: news.words, fresh: now ?? undefined, news: news.card };
    },
    [known],
  );
  /**
   * A decision about one card: `seen` is what it is made on. It holds while nothing is new on that card, whatever agents have written to the others. A server
   * compares card by card itself, but by the version the page sends, and the page has read the board again since the person opened the card: what came with
   * that only the page knows. It says so before anything is sent, so nobody is asked for their finger in vain.
   */
  const decide = useCallback(
    async (seen: Card | undefined, send: (v: number) => Promise<BoardPayload>): Promise<OperationResult> => {
      if (seen === undefined) return write(send);
      const holds = (now: Board | null) => now === null || newsFor(seen, now) === null;
      const late = () => Promise.reject(new Error(t('The card has changed meanwhile. Look at it and try again.', 'Карточку тем временем изменили. Посмотрите и повторите.')));
      // Asked before every try, the first one too: while it waited for its turn, the page may have read the board again.
      const r = await write((v) => (holds(latest.current) ? send(v) : late()), holds);
      return r.ok ? r : (tell(seen, latest.current) ?? r);
    },
    [tell, write],
  );

  /** By the board the page shows, or by a newer one that has just come. */
  const changedIn = useCallback(
    (id: string, now: Board | null): string | null => {
      const card = now?.cards.find((c) => c.id === id);
      const [seen, code] = [known.seen(card), codeNews(id)];
      const names = [...(card === undefined || seen === undefined ? [] : newsOf(seen, card)), ...(code.length > 0 ? [t('the code', 'код')] : [])];
      return names.length === 0 ? null : names.join(', ');
    },
    [codeNews, known],
  );
  const changedSince = useCallback((id: string) => changedIn(id, board), [board, changedIn]);
  const acceptTogether = useCallback(
    async (ids: readonly string[]): Promise<TogetherResult> => {
      const stayed = new Map<string, Stayed>();
      /** Asked anew before every try: an agent may write while the answer is on its way. */
      const left = (): string[] =>
        ids.filter((id) => {
          const words = stayed.has(id) ? null : changedIn(id, latest.current);
          if (words !== null) stayed.set(id, { id, why: 'changed', words });
          return !stayed.has(id);
        });
      const seen: Record<string, string> = Object.assign({}, ...ids.map((id) => looked[id] ?? {}));
      let said: Together | null = null;
      const r = await write(
        async (v) => {
          const now = left();
          if (now.length === 0) throw new Error(t('All of them have changed while you were reading. Look at them one by one.', 'Все они изменились, пока вы читали. Посмотрите их по одной.'));
          const answer = await api.acceptTogether(tenant, v, now, seen);
          said = answer;
          return answer;
        },
        () => left().length > 0,
      );
      const { accepted, stayed: there } = (said as Together | null) ?? { accepted: [], stayed: [] };
      if (there.some((x) => x.why === 'code_changed')) loadPulls(); // the person looks at what they had not seen
      // The server says that a card has changed, and the board that came with its answer says what.
      for (const x of there) stayed.set(x.id, x.why === 'changed' ? { ...x, words: changedIn(x.id, latest.current) ?? '' } : x);
      return { ...r, accepted, stayed: [...stayed.values()] };
    },
    [changedIn, loadPulls, looked, tenant, write],
  );

  const openCardRef = useCallback(
    (id: string) => {
      if (board === null) return;
      if (board.cards.some((c) => c.id === id)) {
        if (openDialog({ kind: 'edit', id })) setShelfView(null);
        return;
      }
      const shelf = (['archive', 'trash'] as const).find((s) => board[s].some((c) => c.id === id));
      if (shelf) {
        if (openDialog(null)) openShelfView(shelf, id);
        return;
      }
      setNotice(t(`Project "${tenant}" has no card ${id}: not on the board, in the archive or in the trash.`, `Карточки ${id} на доске проекта "${tenant}" нет - ни на доске, ни в архиве, ни в корзине.`));
    },
    [board, openDialog, openShelfView, tenant],
  );
  const openCardOf = useCallback(
    (project: string, id: string) => {
      if (project === tenant) openCardRef(id);
      else if (mayLeave()) onOpenCard?.(project, id);
    },
    [mayLeave, onOpenCard, openCardRef, tenant],
  );

  // The card from the address opens once, when the board is first read.
  const initialDone = useRef(false);
  useEffect(() => {
    if (initialDone.current || initialCard === null || board === null) return;
    initialDone.current = true;
    openCardRef(initialCard);
  }, [board, initialCard, openCardRef]);

  // The hand-overs are not in the board file, so the server looks through them, once the typing has paused.
  const query = filter.query.trim();
  const [said, setSaid] = useState<{ query: string; ids: ReadonlySet<string> }>({ query: '', ids: NOBODY });
  useEffect(() => {
    if (query.length < 3) return;
    let left = false;
    const timer = setTimeout(() => {
      // Without an answer the search still goes through the cards.
      api.findHandOvers(tenant, query).then(({ cards }) => left || setSaid({ query, ids: new Set(cards) }), () => {});
    }, 250);
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [query, tenant]);
  const saidIn = said.query === query ? said.ids : NOBODY;

  const claims = payload?.claims;
  const visibleCards = useMemo(() => {
    if (board === null) return [];
    const facts = ({ id, milestone }: Card) => {
      const pull = pulls?.cards[id]?.[0];
      return { held: claims?.[id] !== undefined, pullTrouble: pull !== undefined && pullTrouble(pull), said: saidIn.has(id), milestone: milestoneOf(board, milestone)?.title };
    };
    return board.cards.filter((c) => matchesFilter(c, filter, facts(c)));
  }, [board, claims, filter, pulls, saidIn]);
  const unseenActivity = useMemo(
    () => (activity === null || seenActivity === null ? 0 : tally(activity.entries, seenActivity).byAgents),
    [activity, seenActivity],
  );

  const value = useMemo<KanbanContextValue>(() => {
    const shelved = (id: string): Card | undefined => (board === null ? undefined : [...board.archive, ...board.trash].find((c) => c.id === id));
    /** The card it is put before may have gone to another stage meanwhile. Then it goes to the end: the decision is about the stage. */
    const beside = (before: string | null, stage: StageId): string | null =>
      folder && before !== null && latest.current?.cards.find((c) => c.id === before)?.stage !== stage ? null : before;
    return {
      tenant,
      can,
      onBudget,
      onConnect: onConnect && (() => onConnect((board?.next_number ?? 1) - 1)),
      status,
      loadError,
      board,
      today,
      meta: payload?.meta ?? null,
      git: payload?.git ?? null,
      claims: payload?.claims ?? {},
      checked: payload?.checked,
      pulls,
      saving,
      notice,
      dismissNotice,
      showNotice: setNotice,
      tab,
      setTab,
      filter,
      setFilter,
      visibleCards,
      view,
      setView,
      dialog,
      openDialog,
      setUnsaved,
      mayLeave,
      shelfView,
      openShelfView,
      shelfQuery,
      openCardRef,
      openCardOf,
      projects,
      reload,
      importPlan: (cards, milestones) => write((v) => api.importPlan(tenant, v, cards, milestones)),
      createCard: async (fields) => {
        let made: Card | undefined;
        let milestone: string | undefined;
        const r = await write(async (v) => {
          const answer = await api.createCard(tenant, v, fields);
          made = answer.card;
          milestone = milestoneOf(answer.board, answer.card.milestone)?.title;
          return answer;
        }, () => folder);
        // A card that the filter hides looks as if it had not been added, and gets added once more.
        if (made !== undefined && !matchesFilter(made, filter, { held: false, pullTrouble: false, milestone })) setNotice(t(`${made.id} is added to Inbox, but the filter hides it.`, `${made.id} добавлена в Inbox, но её скрывает отбор.`));
        return r;
      },
      updateCard: async (id, patch, reason) => {
        const [seen, shown] = [board?.cards.find((c) => c.id === id), shownCode(id)];
        const send = (v: number) => api.updateCard(tenant, v, id, patch, reason, shown);
        // Accepted or sent back in the form: the same decision as by the buttons.
        const decided = seen?.stage === 'verify' && patch.stage !== undefined;
        const r = decided
          ? await decide(known.seen(seen), send)
          : await write(send, (fresh) => {
              // An agent has written to the card meanwhile. If not to these fields, the person need not press the button again.
              const now = fresh.cards.find((c) => c.id === id);
              return seen !== undefined && now !== undefined && sameFields(seen, now, patch);
            });
        if (r.ok) wrote(id, [...Object.keys(patch), ...(patch.stage === undefined ? [] : ['history'])]);
        return decided ? r : (tell(seen, r.fresh) ?? r);
      },
      moveCard: (id, stage, beforeId, here = false) => {
        const card = board?.cards.find((c) => c.id === id);
        const shown = shownCode(id);
        // Dragged, or moved from the menu: the code is accepted with the card, so the person looks at it first.
        if (card !== undefined && accepts(card.stage, stage) && can.lead && shown === undefined && seenCode(pulls?.cards[id]) !== undefined) {
          openCardRef(id);
          return Promise.resolve({ ok: false, message: t(`${id} has a pull request: look at the code and accept it here.`, `У ${id} есть pull request: посмотрите код и примите здесь.`) });
        }
        const seen = known.seen(card);
        if (card === undefined || !isReturn(card.stage, stage)) {
          return decide(seen, (v) => api.moveCard(tenant, v, id, stage, beside(beforeId, stage), undefined, shown)).then((r) => {
            if (r.ok) wrote(id, ['stage', 'history']);
            return r;
          });
        }
        // Told before the reason is typed, not after it.
        const late = tell(seen, latest.current);
        return late !== null ? Promise.resolve(late) : new Promise((settle) => setReturning({ card: seen ?? card, to: stage, before: beforeId, here, settle }));
      },
      returning,
      answerReturn: async (reason) => {
        if (returning === null) return OK;
        const { card, to, before, settle } = returning;
        const r = reason === null ? OK : await decide(card, (v) => api.moveCard(tenant, v, card.id, to, beside(before, to), reason));
        // Refused: the window stays open with the message and what was typed.
        if (r.ok) {
          if (reason !== null) wrote(card.id, ['stage', 'history']);
          setReturning(null);
          settle(r);
        } else if (r.news !== undefined) setReturning({ ...returning, card: r.news });
        return r;
      },
      deleteCard: (id) => decide(shelved(id), (v) => api.deleteCard(tenant, v, id)),
      setWip: (stage, limit) => write((v) => api.setWip(tenant, v, stage, limit), (fresh) => folder && fresh.wip[stage] === board?.wip[stage]),
      changeTimeline: async (change, shown) => {
        let milestone: Milestone | undefined;
        const r = await write(async (v) => {
          // One person works on the board of a folder, and any card an agent has written makes its version an older one. On a server there are
          // several who set dates, and it compares only what they have changed (abilities.ts).
          const answer = await api.timeline(tenant, folder || change.do === 'shift' ? null : (shown ?? v), change);
          milestone = answer.milestone ?? undefined;
          return answer;
        }, undefined, (e) => isStale(e) || isGone(e));
        return { ...r, milestone };
      },
      // The board refuses it by itself when the words have become others meanwhile.
      turnRequirement: (id, turn) => write((v) => api.requirement(tenant, v, id, turn), (fresh) => folder && fresh.requirements?.list.some((r) => r.id === id && r.dropped === undefined && r.text === turn.was) === true),
      turning,
      askTurn: setTurning,
      openTimeline,
      openTimelineOf,
      askedMilestone,
      shelveCard: (id, shelf, reason) => decide(board?.cards.find((c) => c.id === id), (v) => api.shelveCard(tenant, v, id, shelf, reason)),
      restoreCard: (id) => decide(shelved(id), (v) => api.restoreCard(tenant, v, id)),
      answerQuestion: async (id, question, answer) => {
        const r = await write(() => api.answerQuestion(tenant, id, question, answer));
        if (r.ok) wrote(id, ['questions']);
        return r;
      },
      readCard,
      readTogether,
      changedSince,
      acceptTogether,
      queueOpen,
      queueAt,
      waits,
      showQueue,
      codeNews,
      lookAtNews,
      acceptCode: (id) => {
        const shown = shownCode(id) ?? {};
        return write(() => api.acceptCode(tenant, id, shown));
      },
      // Git checks not the board version but what the window showed: the index fingerprint and HEAD.
      commitCard: (id) => write(() => api.commit(tenant, id, payload?.git.index ?? '', payload?.git.head ?? null)),
      push: () => write(() => api.push(tenant, payload?.git.head ?? null)),
      freeCard: (id) => write(() => api.freeCard(tenant, id)),
      saidIn,
      economics,
      economicsError,
      collecting,
      collectUsage,
      activity,
      activityError,
      seenActivity,
      markActivitySeen,
      unseenActivity,
    };
  }, [acceptTogether, activity, activityError, askedMilestone, board, can, changedSince, codeNews, collecting, collectUsage, decide, dialog, dismissNotice, economics, economicsError, filter, folder, known, loadError, lookAtNews, markActivitySeen, mayLeave, notice, onBudget, onConnect, openCardOf, openCardRef, openDialog, openShelfView, openTimeline, openTimelineOf, payload, projects, pulls, queueAt, queueOpen, reload, returning, saidIn, saving, seenActivity, setUnsaved, setView, shelfQuery, shelfView, showQueue, shownCode, status, tab, tell, tenant, today, turning, unseenActivity, view, visibleCards, waits, write, wrote]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
