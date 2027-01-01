// Pull requests of the project's cards: which one belongs to which card, whether it is merged, and how its checks went.
//
// THE BOARD DOES NOT RECORD THE STATE, IT ASKS GITHUB, the same way it asks git about commits. The card may hold numbers
// (`pull_requests`), for a pull request that does not name it; the rest are found by themselves: the card id comes first in the
// title, in the name of the branch, or in the subject of a commit. "K-012, K-013: …" is about both; "K-012, after K-007" is not
// about K-007.
//
// A STRANGER'S PULL REQUEST IS NOT FOUND BY ITSELF. In a public repository anyone can open one from a fork and name any card
// in it. Such a one is shown only when its number is written on the card. Titles are for the page: agents do not get them,
// because that text comes from outside.
//
// IN A FORK that has no pull requests of its own, they are looked for in the repository it came from. There only the ones sent
// from this fork count: the others have cards of their own.
//
// NETWORK: `gh api graphql`, read only, for the repository in `git remote`, at most once a minute and only while somebody is
// looking. To switch it off in a project: `git config kanban.pulls off`.

import { execFile } from 'node:child_process';
import type { Board, Card } from '../src/domain/board.ts';
import { HUB_FILE, touchedInPull } from '../src/domain/touched.ts';
import type { HubFile, Touched } from '../src/domain/touched.ts';
import { t } from '../src/i18n/index.ts';
import { githubRepo } from './exposure.ts';
import { program } from './programs.ts';

export type PullState = 'open' | 'draft' | 'merged' | 'closed' | 'unknown';
export type PullChecks = 'ok' | 'failed' | 'running' | null;

export interface PullRef {
  readonly number: number;
  readonly url: string;
  readonly state: PullState;
  /** `null` when the repository runs no checks on it, or it is not known. */
  readonly checks: PullChecks;
  /** Reviewers asked for changes, or approved. */
  readonly review: 'approved' | 'changes' | null;
  readonly title: string | null;
  /** The last commit, when the board keeps track of it: a person accepts the code they saw. */
  readonly sha?: string;
  /** The page with the whole difference up to this very commit: what comes later is not on it. */
  readonly look?: string;
  /** The branch it goes into, when that is not the main one: a person sees only the difference from it. */
  readonly base?: string;
  /** The card is accepted, and this is not the code that was accepted with it. */
  readonly changed?: true;
  /** With `changed`: the page with what has come since the acceptance, or with all of it when nothing of this pull request was accepted. */
  readonly changes?: string;
  /**
   * It changes the checks themselves: earlier tests or rules (src/domain/touched.ts). `null`: that could not be seen. Absent when it does not, and for
   * one the board has not asked about. For the page only: names of files come from outside, and agents do not get them.
   */
  readonly touched?: Touched | null;
}

/** A pull request as GitHub gave it, with the cards it names. */
export interface Pull extends PullRef {
  readonly cards: readonly string[];
}

/**
 * What the check of the board on GitHub is worth. on: nothing gets into the main branch without it. told: it is there, and can be passed by. none: no
 * repository is tied. lost: GitHub does not let the board in.
 */
export type Guard = 'on' | 'told' | 'none' | 'lost';

export interface PullsReport {
  readonly repo: string | null;
  /** Why the state is not known; `null` when it is, or when there is nothing to ask. */
  readonly problem: string | null;
  /** Only from a server: the board in a folder has no check of its own. */
  readonly guard?: Guard;
  readonly cards: Readonly<Record<string, readonly PullRef[]>>;
}

export interface RawPulls {
  /** The repository this one was forked from. */
  readonly parent: string | null;
  readonly pulls: readonly RawPull[];
}
/** Asks GitHub about a repository. Tests put their own in. Throws with a sentence when it cannot. */
export type PullLookup = (repo: string) => Promise<RawPulls>;

export interface RawPull {
  /** Only of those that are still open. */
  readonly files?: { readonly totalCount: number; readonly nodes: readonly HubFile[] } | null;
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly isDraft: boolean;
  readonly isCrossRepository: boolean;
  readonly headRepository: { readonly nameWithOwner: string } | null;
  readonly headRefName: string;
  readonly reviewDecision: string | null;
  readonly commits: { readonly nodes: ReadonlyArray<{ readonly commit: { readonly messageHeadline: string } }> };
  readonly last: { readonly nodes: ReadonlyArray<{ readonly commit: { readonly statusCheckRollup: { readonly state: string } | null } }> };
}

const TTL_MS = 60_000;
const TIMEOUT_MS = 20_000;
/** On a card the newest are enough. */
const PER_CARD = 5;

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    parent { nameWithOwner }
    pullRequests(first: 60, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number title state isDraft isCrossRepository headRepository { nameWithOwner } headRefName reviewDecision
        commits(first: 40) { nodes { commit { messageHeadline } } }
        last: commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
    open: pullRequests(first: 20, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { number files(first: 100) { totalCount nodes { ${HUB_FILE} } } }
    }
  }
}`;

export const askPulls: PullLookup = (repo) =>
  new Promise((done, fail) => {
    const [owner, name] = repo.split('/');
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`];
    execFile(program('gh'), args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        if ((error as { killed?: boolean }).killed) return fail(new Error(t(`no answer in ${TIMEOUT_MS / 1000} seconds`, `нет ответа ${TIMEOUT_MS / 1000} секунд`)));
        const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
        const said = `${stderr}`.split(/\r?\n/).find((l) => l.trim() !== '')?.trim() ?? error.message.split('\n')[0];
        return fail(new Error(missing ? t('the GitHub CLI (gh) is not installed', 'не установлен GitHub CLI (gh)') : String(said)));
      }
      try {
        const { parent, pullRequests, open } = (JSON.parse(stdout) as { data: { repository: { parent: { nameWithOwner: string } | null; pullRequests: { nodes: RawPull[] }; open: { nodes: Pick<RawPull, 'number' | 'files'>[] } } } }).data.repository;
        const files = new Map(open.nodes.map((p) => [p.number, p.files]));
        done({ parent: parent?.nameWithOwner ?? null, pulls: pullRequests.nodes.map((p) => (files.has(p.number) ? { ...p, files: files.get(p.number) ?? null } : p)) });
      } catch {
        fail(new Error(t('the answer of gh could not be read', 'ответ gh не прочитался')));
      }
    });
  });

const ID = /\bK-\d{3,}\b/gi;
/** The first card, with the ones listed right after it: "K-012, K-013". */
const FIRST = /\bK-\d{3,}\b(?:(?:\s*[,;/+&·]\s*|\s+(?:and|и)\s+)K-\d{3,}\b)*/i;
const firstIn = (s: string) => (FIRST.exec(s)?.[0].match(ID) ?? []).map((x) => x.toUpperCase());

const stateOf = (p: RawPull): PullState => (p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'closed' : p.isDraft ? 'draft' : 'open');
const checksOf = (p: RawPull): PullChecks => {
  const s = p.last.nodes[0]?.commit.statusCheckRollup?.state;
  return s === undefined ? null : s === 'SUCCESS' ? 'ok' : s === 'FAILURE' || s === 'ERROR' ? 'failed' : 'running';
};

/** `null` from GitHub is "it did not say". */
const touchedBy = ({ files }: RawPull): Pick<PullRef, 'touched'> => {
  if (files === undefined) return {};
  const touched = files === null ? null : touchedInPull(files.nodes, files.totalCount <= files.nodes.length);
  return touched?.count === 0 ? {} : { touched };
};

const urlOf = (repo: string, n: number) => `https://github.com/${repo}/pull/${n}`;

/** `own` is the project's repository: the same one, or the fork the pull request has to come from. */
export function readPull(repo: string, p: RawPull, own: string = repo): Pull {
  const named = [p.title, p.headRefName.replaceAll('_', '-'), ...p.commits.nodes.map((c) => c.commit.messageHeadline)].flatMap(firstIn);
  // By name only in a fork: a renamed repository still answers to its old one.
  const ours = own === repo ? !p.isCrossRepository : p.headRepository?.nameWithOwner.toLowerCase() === own.toLowerCase();
  return {
    number: p.number,
    url: urlOf(repo, p.number),
    state: stateOf(p),
    checks: checksOf(p),
    review: p.reviewDecision === 'APPROVED' ? 'approved' : p.reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : null,
    title: p.title,
    ...touchedBy(p),
    cards: ours ? [...new Set(named)] : [],
  };
}

/** What is accepted, in one word: this commit, going into this branch. The page sends it back, and it has to be the last one still. */
export const codeOfPull = (p: Pick<PullRef, 'sha' | 'base'>): string | undefined => (p.sha === undefined || p.base === undefined ? p.sha : `${p.sha}>${p.base}`);

const isLive = (p: PullRef) => p.state === 'open' || p.state === 'draft';

/** The pull requests of one card: written on it, and found by its id. The ones still open come first, then the newest. */
export function pullsOfCard(card: Pick<Card, 'id' | 'pull_requests'>, repo: string, pulls: readonly Pull[]): PullRef[] {
  const written = card.pull_requests ?? [];
  const found = pulls.filter((p) => written.includes(p.number) || p.cards.includes(card.id));
  const unknown = written
    .filter((n) => !found.some((p) => p.number === n))
    .map((n): PullRef => ({ number: n, url: urlOf(repo, n), state: 'unknown', checks: null, review: null, title: null }));
  return [...found.map(({ cards: _, ...ref }) => ref), ...unknown]
    .sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.number - a.number)
    // What is accepted along with the card is never left out.
    .filter((p, i) => i < PER_CARD || written.includes(p.number) || (p.sha !== undefined && p.state !== 'closed'));
}

interface Known {
  /** When GitHub was asked. */
  readonly at: number;
  /** When it answered: older than `at` if the last answer did not come. */
  readonly told: number;
  /** The project's own repository; `repo` is another one when it is a fork. */
  readonly origin?: string;
  readonly repo: string | null;
  readonly pulls: readonly Pull[];
  readonly problem: string | null;
}

/** What is known about the pull requests of every project, read again when it gets old. */
export class Pulls {
  readonly #ask: PullLookup;
  readonly #now: () => number;
  readonly #known = new Map<string, Known>();
  readonly #asking = new Map<string, Promise<Known>>();

  constructor(ask: PullLookup = askPulls, now: () => number = Date.now) {
    this.#ask = ask;
    this.#now = now;
  }

  async #read(dir: string): Promise<Known> {
    const remote = await githubRepo(dir);
    const now = this.#now();
    if (remote === null) return { at: now, told: now, repo: null, pulls: [], problem: null };
    try {
      let repo = remote.repo;
      let answer = await this.#ask(repo);
      if (answer.pulls.length === 0 && answer.parent !== null) {
        repo = answer.parent;
        answer = await this.#ask(repo);
      }
      const pulls = answer.pulls.map((p) => readPull(repo, p, remote.repo));
      // A project in a subfolder shares the repository with others that have a K-001 of their own.
      return { at: this.#now(), told: this.#now(), origin: remote.repo, repo, pulls: remote.whole ? pulls : pulls.map((p) => ({ ...p, cards: [] })), problem: null };
    } catch (e) {
      // The last known state is better than none, as long as the reason is shown. Of this project, not of its former remote.
      const was = this.#known.get(dir);
      const same = was?.origin === remote.repo ? was : undefined;
      return { at: this.#now(), told: same?.told ?? 0, origin: remote.repo, repo: same?.repo ?? remote.repo, pulls: same?.pulls ?? [], problem: t(`GitHub did not tell the state of pull requests: ${(e as Error).message}`, `GitHub не сообщил состояние pull request'ов: ${(e as Error).message}`) };
    }
  }

  #fresh(dir: string): Promise<Known> {
    const known = this.#known.get(dir);
    if (known && this.#now() - known.at < TTL_MS) return Promise.resolve(known);
    const running = this.#asking.get(dir);
    if (running) return running;
    const asking = this.#read(dir)
      .then((next) => {
        this.#known.set(dir, next);
        return next;
      })
      .finally(() => this.#asking.delete(dir));
    this.#asking.set(dir, asking);
    return asking;
  }

  /** For the page: waits for GitHub. */
  async report(dir: string, board: Board): Promise<PullsReport> {
    const { repo, pulls, problem } = await this.#fresh(dir);
    if (repo === null) return { repo, problem, cards: {} };
    const cards = [...board.cards, ...board.archive].map((c) => [c.id, pullsOfCard(c, repo, pulls)] as const).filter(([, list]) => list.length > 0);
    return { repo, problem, cards: Object.fromEntries(cards) };
  }

  /** For an agent: waits a little, then answers with what is known. `note` says why the state may be old. */
  async ofCards(dir: string, cards: readonly Card[], waitMs: number): Promise<{ readonly cards: ReadonlyMap<string, readonly PullRef[]>; readonly note: string | null }> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<Known | undefined>((r) => {
      timer = setTimeout(() => r(this.#known.get(dir)), waitMs);
    });
    const known = await Promise.race([this.#fresh(dir), late]).finally(() => clearTimeout(timer));
    const repo = known?.repo ?? null;
    if (known === undefined || repo === null) return { cards: new Map(), note: null };
    const minutes = Math.floor((this.#now() - known.told) / 60_000);
    const why = known.problem ?? (this.#now() - known.told < TTL_MS ? null : t('GitHub has not answered yet.', 'GitHub ещё не ответил.'));
    const note = why === null || known.told === 0 ? why : `${why} ${t(`The state of pull requests is ${minutes} min old.`, `Состоянию pull request'ов ${minutes} мин.`)}`;
    return { cards: new Map(cards.map((c) => [c.id, pullsOfCard(c, repo, known.pulls)])), note };
  }
}
