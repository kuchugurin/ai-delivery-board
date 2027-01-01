// Git of a project, for the board: which cards are committed, committing an accepted card, and pushing.
//
// THE COMMIT HOLDS WHAT THE AGENT STAGED, NOT "EVERYTHING CHANGED". Finishing a task, the agent stages its files and writes
// the commit message into the card's record as a ```commit block. The button commits exactly the index, plus the board
// file that says "accepted". With nothing staged the button is disabled and says why.
//
// THE BOARD DOES NOT RECORD WHAT IS COMMITTED, IT ASKS GIT: the latest commit whose subject names the card first. A second
// memory would drift away from history.
//
// GIT RUNS WITHOUT A SHELL (execFile) with constant arguments. The branch and its upstream come from git, the message goes
// to git as a file. A request brings only the card id and what the dialog showed: the index fingerprint and HEAD. If they
// have changed, nothing is done and the dialog is read again.
//
// THE REPOSITORY IS THE PROJECT FOLDER ITSELF. A project inside a larger repository is not committed from the board: the
// commit would land in someone else's history.
//
// NOTHING SENSITIVE GOES PUBLIC: see exposure.ts. ONE GIT AT A TIME: a second commit or push is refused, not queued.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ACCEPTED_STAGES, BOARD_FILE, PDLC_DIR, cardLabel, stageTitle } from '../src/domain/board.ts';
import { count, t } from '../src/i18n/index.ts';
import { LOCAL_FILES, exposureMessage, isExposed, sensitiveCards, visibilityOf } from './exposure.ts';
import type { Exposed, VisibilityLookup } from './exposure.ts';
import { CAREFUL, CAREFUL_ENV, READING_ENV, program } from './programs.ts';
import type { Board, Card } from '../src/domain/board.ts';
import { commitMessageOf } from '../src/domain/record.ts';
import { isCheckFile, touchedOf } from '../src/domain/touched.ts';
import type { FileChange, Touched } from '../src/domain/touched.ts';

const GIT_TIMEOUT_MS = 15_000;
/** A commit runs the hooks of the project, and those may run its linters and tests. */
export const COMMIT_TIMEOUT_MS = 120_000;
/** A push goes over the network: more time, but not endless, or a hung push would keep git busy forever. */
export const PUSH_TIMEOUT_MS = 90_000;
/** How many recent commits are searched for a card's commit. */
const LOG_DEPTH = 400;

export interface GitCommit {
  readonly hash: string;
  readonly short: string;
  readonly subject: string;
  /** The card the subject names first; `null` if it names none. */
  readonly card: string | null;
  readonly when: string;
}

export interface GitState {
  readonly branch: string | null;
  readonly upstream: string | null;
  readonly head: string | null;
  /** Commits the remote does not have, newest first. */
  readonly ahead: readonly GitCommit[];
  /** Staged paths: what will be committed. */
  readonly staged: readonly string[];
  /** What of the checks themselves is changed in them. */
  readonly touched: Touched;
  /** The board changed since the last commit and git does not ignore it: it goes in with the index. */
  readonly boardChanged: boolean;
  /** Fingerprint of the index and HEAD: a commit is made only if the dialog showed the same. */
  readonly index: string;
  readonly problem: string | null;
  readonly byCard: ReadonlyMap<string, GitCommit>;
}

export type CommitState =
  | { readonly kind: 'done'; readonly short: string; readonly subject: string; readonly pushed: boolean }
  /** `touched`: earlier tests or rules are changed in it (src/domain/touched.ts); absent when they are not. */
  | { readonly kind: 'ready'; readonly subject: string; readonly files: readonly string[]; readonly touched?: Touched }
  | { readonly kind: 'none'; readonly reason: string };

/** Git as the page sees it: the branch, what is not pushed, and the commit state of every card. */
export interface GitView {
  readonly branch: string | null;
  readonly upstream: string | null;
  readonly head: string | null;
  readonly index: string;
  readonly ahead: readonly (GitCommit & { readonly title: string | null })[];
  /** Why a push is not possible; `null` means it is, if there is anything to push. */
  readonly problem: string | null;
  readonly cards: Readonly<Record<string, CommitState>>;
}

type GitRun = { readonly ok: true; readonly out: string } | { readonly ok: false; readonly message: string; readonly timedOut: boolean };

/** `reads`: the board only looks. What a person has pressed, a commit and a push, may go to the network and run what the project has set for it. */
function git(cwd: string, args: readonly string[], { reads = true, timeout = GIT_TIMEOUT_MS }: { readonly reads?: boolean; readonly timeout?: number } = {}): Promise<GitRun> {
  return new Promise((done) => {
    execFile(
      program('git'),
      [...CAREFUL, ...args],
      {
        cwd,
        timeout,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        // The server cannot open a login window: a git that needs a password must fail at once, not wait.
        env: { ...process.env, ...(reads ? READING_ENV : CAREFUL_ENV), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
      },
      (error, stdout, stderr) => {
        if (!error) {
          done({ ok: true, out: stdout });
          return;
        }
        const said = `${stderr}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        done({ ok: false, message: said.join('\n') || error.message, timedOut: (error as { killed?: boolean }).killed === true });
      },
    );
  });
}

const CARD_IN_SUBJECT = /\b(K-\d{3,})\b/;
const SEP = '\u001f';
const LOG_FORMAT = '--format=%H%x1f%h%x1f%cI%x1f%s';

function commitsOf(out: string): GitCommit[] {
  return out
    .split('\n')
    .filter((line) => line.includes(SEP))
    .map((line) => {
      const [hash, short, when, ...rest] = line.split(SEP);
      const subject = rest.join(SEP);
      return { hash: hash ?? '', short: short ?? '', when: when ?? '', subject, card: CARD_IN_SUBJECT.exec(subject)?.[1] ?? null };
    });
}

const NOTHING: Touched = { files: [], count: 0 };

const failed = (problem: string): GitState => ({
  branch: null,
  upstream: null,
  head: null,
  ahead: [],
  staged: [],
  touched: NOTHING,
  boardChanged: false,
  index: '',
  problem,
  byCard: new Map(),
});

const samePath = (a: string, b: string) => {
  const norm = (p: string) => {
    let real = p;
    try {
      real = realpathSync.native(p);
    } catch {
      /* git may spell the path its own way; compare as is */
    }
    const s = real.replace(/\\/g, '/').replace(/\/+$/, '');
    return process.platform === 'win32' ? s.toLowerCase() : s;
  };
  return norm(a) === norm(b);
};

/** `git diff --numstat -z`: "added, removed, path", and for a renamed file an empty path with the former and the new one after it. "-" is a file without lines. */
function changesOf(out: string, kinds: ReadonlyMap<string, FileChange['kind']>): FileChange[] {
  const found: FileChange[] = [];
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const [, added, removed, path] = /^(\d+|-)\t(\d+|-)\t([^]*)$/.exec(parts[i] ?? '') ?? [];
    if (path === undefined) continue;
    const lines = { added: Number(added) || 0, removed: Number(removed) || 0 };
    if (path !== '') found.push({ path, kind: kinds.get(path) ?? 'modified', ...lines });
    else {
      found.push({ path: parts[i + 2] ?? '', was: parts[i + 1] ?? '', kind: 'renamed', ...lines });
      i += 2;
    }
  }
  return found;
}

/**
 * Whether the board file is another than the one in the index. `entry`: what `git ls-files --stage -v --debug` says of it. `git diff` would first put the
 * file through a filter that the repository names, and that is a program. Only the line ends may differ: git changes them by itself. Behind a filter
 * (Git LFS, git-crypt) the index never holds what lies on the disk; there it is the time and the size of the file that tell, and git keeps those too.
 */
async function differs(projectDir: string, entry: string): Promise<boolean> {
  const file = join(projectDir, ...BOARD_FILE.split('/'));
  const body = await readFile(file).catch(() => null);
  if (entry.trim() === '') return body !== null; // not in git yet
  const [, tag = '', blob = ''] = /^(\S) \d+ ([0-9a-f]+) 0\t/.exec(entry) ?? [];
  // Told not to look at it (assume-unchanged, skip-worktree): git says nothing of it either.
  if (/[a-zS]/.test(tag)) return false;
  if (body === null || blob === '') return true; // deleted, or in the middle of a merge
  const as = (b: Buffer) => createHash(blob.length === 64 ? 'sha256' : 'sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  if (as(body) === blob || as(Buffer.from(body.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')) === blob) return false;
  const [, seconds, nanos] = /^ +mtime: (\d+):(\d+)$/m.exec(entry) ?? [];
  const size = /^ +size: (\d+)/m.exec(entry)?.[1];
  const now = await stat(file, { bigint: true }).catch(() => null);
  if (now === null || seconds === undefined || nanos === undefined || String(now.size) !== size) return true;
  // A git that keeps whole seconds writes no parts of them.
  if (String(now.mtimeNs / 1_000_000_000n) !== seconds || (Number(nanos) !== 0 && now.mtimeNs % 1_000_000_000n !== BigInt(nanos))) return true;
  const attribute = await git(projectDir, ['check-attr', '-z', 'filter', '--', BOARD_FILE]);
  return !attribute.ok || /^(?:unspecified|unset|set|)$/.test(attribute.out.split('\0')[2] ?? '');
}

/** Read the project's git. Writes nothing, and starts nothing that the repository names. */
export async function readGit(projectDir: string): Promise<GitState> {
  // One process for three questions: starting git is the slow part, and every answer of the board waits for it. Without
  // commits the joint question fails, and then the folder is asked about alone.
  const where = await git(projectDir, ['rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD']);
  const top = where.ok ? where : await git(projectDir, ['rev-parse', '--show-toplevel']);
  if (!top.ok) return failed(t('The project is not in git, so commit and push are not available here.', 'Проект не в git - коммит и отправка с доски недоступны.'));
  const topDir = top.out.split(/\r?\n/)[0]?.trim() ?? '';
  if (!samePath(topDir, projectDir)) {
    return failed(t(`The project folder is not the root of its repository (git root: ${topDir}). The board does not commit here: it would land in another history.`, `Папка проекта - не корень своего репозитория (корень git: ${topDir}). Коммит с доски не делается: он ушёл бы в чужую историю.`));
  }
  if (!where.ok) return failed(t('The repository has no commits yet. Make the first one in a terminal.', 'В репозитории ещё нет коммитов - первый делается из терминала.'));
  const [, head, ref] = where.out.trim().split(/\r?\n/);
  const branch = ref && ref !== 'HEAD' ? ref : null;
  const [upstreamRun, aheadRun, logRun, rawRun, entryRun, ignoredRun] = await Promise.all([
    git(projectDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
    git(projectDir, ['log', '-n200', LOG_FORMAT, '@{u}..HEAD']),
    git(projectDir, ['log', `-n${LOG_DEPTH}`, LOG_FORMAT, 'HEAD']),
    git(projectDir, ['-c', 'core.quotepath=off', 'diff', '--cached', '--raw', '-z', '--full-index', '--no-renames']),
    git(projectDir, ['ls-files', '--stage', '-v', '--debug', '--', BOARD_FILE]),
    git(projectDir, ['check-ignore', '-q', '--', BOARD_FILE]),
  ]);
  if (!logRun.ok) return failed(t(`git could not read the history: ${logRun.message}`, `git не прочитал историю: ${logRun.message}`));
  if (!rawRun.ok) return failed(t(`git could not read the index: ${rawRun.message}`, `git не прочитал индекс: ${rawRun.message}`));
  if (!entryRun.ok) return failed(t(`git could not compare the board: ${entryRun.message}`, `git не сравнил доску: ${entryRun.message}`));
  // A branch may have no upstream. That is not a failure but "nowhere to push", and the dialog says so.
  const upstream = upstreamRun.ok ? upstreamRun.out.trim() || null : null;
  let ahead: GitCommit[] = [];
  if (upstream !== null) {
    if (!aheadRun.ok) return failed(t(`git could not compare the branch with its upstream: ${aheadRun.message}`, `git не сравнил ветку с GitHub: ${aheadRun.message}`));
    ahead = commitsOf(aheadRun.out);
  }
  const parts = rawRun.out.split('\0').filter((p) => p !== '');
  const staged: string[] = [];
  const kinds = new Map<string, FileChange['kind']>();
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const path = parts[i + 1] ?? '';
    staged.push(path);
    const letter = parts[i]?.at(-1);
    kinds.set(path, letter === 'A' ? 'added' : letter === 'D' ? 'deleted' : 'modified');
  }
  let touched = NOTHING;
  // Another git, and only when there is something to ask about: most of the time there is not.
  if (staged.some(isCheckFile)) {
    const linesRun = await git(projectDir, ['-c', 'core.quotepath=off', 'diff', '--cached', '--numstat', '-z', '--find-renames']);
    if (!linesRun.ok) return failed(t(`git could not read the index: ${linesRun.message}`, `git не прочитал индекс: ${linesRun.message}`));
    touched = touchedOf(changesOf(linesRun.out, kinds));
  }
  const byCard = new Map<string, GitCommit>();
  for (const commit of commitsOf(logRun.out)) {
    if (commit.card !== null && !byCard.has(commit.card)) byCard.set(commit.card, commit);
  }
  const ignored = ignoredRun.ok; // check-ignore -q: 0 means ignored
  return {
    branch,
    upstream,
    head: head ?? null,
    ahead,
    staged,
    touched,
    boardChanged: !ignored && (staged.includes(BOARD_FILE) || (await differs(projectDir, entryRun.out))),
    index: createHash('sha256').update(`${head}\n${rawRun.out}`).digest('hex').slice(0, 12),
    problem: null,
    byCard,
  };
}

const subjectOf = (message: string) => message.split(/\r?\n/)[0]?.trim() ?? '';

/** What the card says about its commit: done, ready, or why not. */
export function commitState(card: Pick<Card, 'id' | 'record'>, state: GitState): CommitState {
  if (state.problem !== null) return { kind: 'none', reason: state.problem };
  const message = commitMessageOf(card.record);
  const latest = state.byCard.get(card.id);
  const done = (c: GitCommit): CommitState => ({
    kind: 'done',
    short: c.short,
    subject: c.subject,
    // Without an upstream nothing counts as pushed: `ahead` is then empty for another reason.
    pushed: state.upstream !== null && !state.ahead.some((a) => a.hash === c.hash),
  });
  if (message === null) {
    return latest
      ? done(latest)
      : { kind: 'none', reason: t('The card record has no commit message. The agent writes it as a commit block when it finishes.', 'В записи карточки нет сообщения коммита: его пишет агент блоком commit, кончая работу.') };
  }
  const subject = subjectOf(message);
  if (latest && latest.subject === subject) return done(latest);
  if (CARD_IN_SUBJECT.exec(subject)?.[1] !== card.id) {
    return { kind: 'none', reason: t(`The commit subject does not name this card first: there is no "${card.id}" in it.`, `Заголовок сообщения коммита не называет карточку первой: в нём нет "${card.id}".`) };
  }
  if (state.branch === null) return { kind: 'none', reason: t('git is not on a branch, so the board does not commit.', 'git не на ветке - коммит с доски не делается.') };
  if (state.staged.length === 0) {
    return {
      kind: 'none',
      reason: t(
        `The files are not ready to commit. Tell the agent: "git add the files of ${card.id}, do not commit". If you use pull requests, you can skip this.`,
        `Файлы к коммиту не готовы. Напишите агенту: "Добавь файлы ${card.id} в git, без коммита". Если работаете через pull request, это не нужно.`,
      ),
    };
  }
  const files = state.boardChanged && !state.staged.includes(BOARD_FILE) ? [...state.staged, BOARD_FILE] : [...state.staged];
  return { kind: 'ready', subject, files, ...(state.touched.count > 0 ? { touched: state.touched } : {}) };
}

export function gitView(board: Board, state: GitState): GitView {
  const known = [...board.cards, ...board.archive, ...board.trash];
  const titleOf = (id: string | null) => (id === null ? null : known.find((c) => c.id === id)?.title ?? null);
  const problem =
    state.problem ??
    (state.branch === null
      ? t('git is not on a branch: nothing to push.', 'git не на ветке - отправлять нечего.')
      : state.upstream === null
        ? t(`Branch ${state.branch} has no upstream. Make the first push in a terminal.`, `У ветки ${state.branch} нет пары на GitHub - первый пуш делается из терминала.`)
        : null);
  return {
    branch: state.branch,
    upstream: state.upstream,
    head: state.head,
    index: state.index,
    ahead: state.ahead.map((c) => ({ ...c, title: titleOf(c.card) })),
    problem,
    cards: Object.fromEntries(board.cards.map((c) => [c.id, commitState(c, state)])),
  };
}

// --- commit and push -----------------------------------------------------------------------------------------------

let gitBusy = false;

export type GitOutcome =
  | { readonly kind: 'done'; readonly said: string }
  | { readonly kind: 'changed'; readonly message: string }
  | { readonly kind: 'refused'; readonly message: string };

const busy = (): GitOutcome => ({ kind: 'changed', message: t('git is busy with another command from the board. Wait for it and try again.', 'git занят другой командой с доски - дождитесь её и повторите.') });

async function exclusive(run: () => Promise<GitOutcome>): Promise<GitOutcome> {
  if (gitBusy) return busy();
  gitBusy = true;
  try {
    return await run();
  } finally {
    gitBusy = false;
  }
}

/**
 * Commit an accepted card: the index the agent prepared and the board that says "accepted", with the message from the
 * card's record. `index` and `head` are what the dialog showed; if git disagrees, nothing is done.
 */
export function commitCard(
  projectDir: string,
  board: Board,
  id: string,
  shown: { readonly index: unknown; readonly head: unknown },
  ask: VisibilityLookup,
): Promise<GitOutcome> {
  return exclusive(async () => {
    const card = board.cards.find((c) => c.id === id);
    if (!card) return { kind: 'refused', message: t(`Card ${id} is not on the board.`, `Карточки ${id} на доске нет.`) };
    if (!ACCEPTED_STAGES.includes(card.stage)) {
      return { kind: 'refused', message: t(`Only an accepted card (Release, Retro) is committed from the board, and ${card.id} is in ${stageTitle(card.stage)}.`, `Коммит с доски - только у принятой карточки (Release, Retro), а ${card.id} стоит в ${stageTitle(card.stage)}.`) };
    }
    const state = await readGit(projectDir);
    if (state.problem !== null) return { kind: 'refused', message: state.problem };
    if (state.index !== shown.index || state.head !== shown.head) {
      return { kind: 'changed', message: t('The index or the last commit changed while this was open. It has been read again: check the list of files.', 'Индекс git или последний коммит изменились, пока окно было открыто, - окно перечитано: проверьте список файлов.') };
    }
    const view = commitState(card, state);
    if (view.kind === 'done') return { kind: 'refused', message: t(`${card.id} is already committed: ${view.short}.`, `${card.id} уже закоммичена: ${view.short}.`) };
    if (view.kind === 'none') return { kind: 'refused', message: view.reason };
    // The board is not the only way out: the message is taken from the card, and its documents may be staged.
    const secret = sensitiveCards(board);
    const cards = state.boardChanged ? secret : secret.filter((c) => c === card.id || state.staged.some((p) => p.startsWith(`${PDLC_DIR}/${c}/`)));
    const exposed: Exposed = { cards, files: state.staged.filter((p) => LOCAL_FILES.includes(p)) };
    const stop = await exposureRefusal(projectDir, exposed, ask);
    if (stop) return stop;
    // GitHub may take seconds to answer, and agents go on working: what was checked must be what is committed.
    const now = await readGit(projectDir);
    if (now.index !== state.index || now.head !== state.head || now.branch !== state.branch || now.boardChanged !== state.boardChanged) return movedOn();
    const message = commitMessageOf(card.record) ?? '';
    const unstage = () => (state.staged.includes(BOARD_FILE) ? null : git(projectDir, ['reset', '-q', '--', BOARD_FILE], { reads: false }));
    if (state.boardChanged) {
      const add = await git(projectDir, ['add', '--', BOARD_FILE], { reads: false });
      if (!add.ok) return { kind: 'refused', message: t(`git could not stage the board: ${add.message}`, `git не взял доску в коммит: ${add.message}`) };
      // With nothing to protect nobody was asked who can read the repository, so nothing may have appeared since.
      if (!isExposed(exposed) && (await sensitiveInIndex(projectDir))) {
        await unstage();
        return movedOn();
      }
    }
    const dir = mkdtempSync(join(tmpdir(), 'kanban-commit-'));
    try {
      const file = join(dir, 'message.txt');
      writeFileSync(file, `${message}\n`, 'utf8');
      // `whitespace` keeps message lines that start with "#".
      const run = await git(projectDir, ['commit', '--cleanup=whitespace', '-F', file], { reads: false, timeout: COMMIT_TIMEOUT_MS });
      if (!run.ok) {
        await unstage();
        return { kind: 'refused', message: commitRefusal(run.message, run.timedOut) };
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const after = await git(projectDir, ['rev-parse', '--short', 'HEAD']);
    return { kind: 'done', said: t(`Committed: ${after.ok ? after.out.trim() : 'done'} - ${cardLabel(card)}.`, `Закоммичено: ${after.ok ? after.out.trim() : 'коммит записан'} - ${cardLabel(card)}.`) };
  });
}

const movedOn = (): GitOutcome => ({ kind: 'changed', message: t('The files or the commits changed during the check. They have been read again: look at the list and repeat.', 'Файлы или коммиты изменились, пока шла проверка, - они перечитаны: посмотрите список и повторите.') });

/** Whether the staged board holds a card that must not be published. A board that cannot be read counts as one that does. */
async function sensitiveInIndex(projectDir: string): Promise<boolean> {
  const staged = await git(projectDir, ['show', `:${BOARD_FILE}`]);
  try {
    return !staged.ok || sensitiveCards(JSON.parse(staged.out)).length > 0;
  } catch {
    return true;
  }
}

function commitRefusal(message: string, timedOut: boolean): string {
  if (!timedOut) return t(`git did not commit: ${message}`, `git не закоммитил: ${message}`);
  const s = COMMIT_TIMEOUT_MS / 1000;
  return t(`The commit took longer than ${s} seconds and was stopped, most likely by a slow hook of the project. Commit in a terminal, where it has no limit.`, `Коммит шёл дольше ${s} секунд и прерван: скорее всего, долго работает хук проекта. Сделайте коммит в терминале, там ограничения нет.`);
}

/** Asks who can read the remotes, but only when there is something to protect. */
async function exposureRefusal(projectDir: string, exposed: Exposed, ask: VisibilityLookup): Promise<GitOutcome | null> {
  if (!isExposed(exposed)) return null;
  const [remotes, declared] = await Promise.all([git(projectDir, ['remote', '-v']), git(projectDir, ['config', '--local', 'kanban.visibility'])]);
  // "name<TAB>url (push)": fetch and push addresses may differ, so both are looked at.
  const urls = remotes.ok ? remotes.out.split(/\r?\n/).map((l) => l.split('\t')[1]?.replace(/ \((?:fetch|push)\).*$/, '') ?? '').filter(Boolean) : [];
  const visibility = remotes.ok ? await visibilityOf(urls, declared.ok ? declared.out.trim() : null, ask) : 'unknown';
  return visibility === 'private' ? null : { kind: 'refused', message: exposureMessage(exposed, visibility) };
}

/** Commits not pushed yet, up to `head`, that touch a file, side branches included. */
const touching = (projectDir: string, head: string, path: string) => git(projectDir, ['log', '--full-history', '--format=%H', `@{u}..${head}`, '--', path]);

/** Sensitive cards named by the unpushed commits or by the documents in them, whatever happened to the board file. */
async function namedInCommits(projectDir: string, head: string, secret: readonly string[]): Promise<readonly string[] | string> {
  if (secret.length === 0) return [];
  const log = await git(projectDir, ['-c', 'core.quotepath=off', 'log', '-m', '--name-status', '--no-renames', '--format=%x1e%s', `@{u}..${head}`]);
  if (!log.ok) return log.message;
  return secret.filter((id) =>
    log.out.split('\u001e').some((commit) => {
      const [subject = '', ...paths] = commit.split('\n');
      return CARD_IN_SUBJECT.exec(subject)?.[1] === id || paths.some((p) => !p.startsWith('D') && p.split('\t')[1]?.startsWith(`${PDLC_DIR}/${id}/`));
    }),
  );
}

/**
 * What the unpushed commits carry. Every one is read: a card removed later is still there in the earlier commit.
 *
 * TWO TRAPS OF `git log -- <path>`. Without `--full-history` it leaves out a merged branch that changed the file and changed
 * it back. And `--diff-filter=d` returns nothing at all in git 2.39, which looked like "nothing to protect"; so deletions
 * are told apart by asking for the file in the commit. A commit that cannot be read stops the push.
 */
async function exposedInCommits(projectDir: string, head: string, board: Board): Promise<Exposed | string> {
  const [named, [boards, ...logs]] = await Promise.all([
    namedInCommits(projectDir, head, sensitiveCards(board)),
    Promise.all([BOARD_FILE, ...LOCAL_FILES].map((path) => touching(projectDir, head, path))),
  ]);
  if (typeof named === 'string') return named;
  if (!boards?.ok) return boards?.message ?? '';
  const hashes = (out: string) => out.split(/\s+/).filter(Boolean);
  const has = async (hash: string, path: string): Promise<boolean | string> => {
    const tree = await git(projectDir, ['ls-tree', '--name-only', hash, '--', path]);
    return tree.ok ? tree.out.trim() !== '' : tree.message;
  };
  const cards = new Set(named);
  for (const hash of hashes(boards.out)) {
    const shown = await git(projectDir, ['show', `${hash}:${BOARD_FILE}`]);
    if (!shown.ok) {
      const present = await has(hash, BOARD_FILE);
      if (present === false) continue; // this commit deletes the board
      return present === true ? shown.message : present;
    }
    try {
      for (const id of sensitiveCards(JSON.parse(shown.out))) cards.add(id);
    } catch {
      return t(`the board in commit ${hash.slice(0, 7)} cannot be read`, `доска в коммите ${hash.slice(0, 7)} не читается`);
    }
  }
  const files: string[] = [];
  for (const [i, log] of logs.entries()) {
    if (!log.ok) return log.message;
    const path = LOCAL_FILES[i] ?? '';
    for (const hash of hashes(log.out)) {
      const present = await has(hash, path);
      if (typeof present === 'string') return present;
      if (present) {
        files.push(path);
        break;
      }
    }
  }
  return { cards: [...cards].sort(), files };
}

const BRANCH = /^(?!-)[\w./-]+$/;

/** Plain words instead of git output for common refusals. */
function pushRefusal(message: string, timedOut: boolean): string {
  if (timedOut) return t(`GitHub did not answer in ${PUSH_TIMEOUT_MS / 1000} seconds, so the push was stopped. The number on Push will show what is left.`, `GitHub не ответил за ${PUSH_TIMEOUT_MS / 1000} секунд - отправка прервана. Число у "Отправить" после перечитывания покажет, что не ушло.`);
  if (/rejected|non-fast-forward|fetch first/i.test(message)) {
    return t('GitHub refused: it has commits you do not. Pull them in a terminal and push again. The board never rewrites history.', 'GitHub не принял: там есть коммиты, которых нет у вас. Подтяните их в терминале и отправьте снова - с доски история не переписывается.');
  }
  if (/could not resolve host|unable to access|failed to connect|connection (?:timed out|refused)/i.test(message)) {
    return t(`No connection to GitHub: ${message.split('\n')[0]}`, `Нет связи с GitHub: ${message.split('\n')[0]}`);
  }
  if (/authentication|could not read username|permission|403|gh auth|not logged/i.test(message)) {
    return t(`GitHub does not know you: check "gh auth status" in a terminal. Git said: ${message.split('\n')[0]}`, `GitHub вас не узнал - проверьте в терминале "gh auth status". Git сказал: ${message.split('\n')[0]}`);
  }
  return t(`git did not push: ${message.split('\n')[0]}`, `git не отправил: ${message.split('\n')[0]}`);
}

/**
 * Push the current branch to its upstream, up to `head`: the last commit the dialog showed and the last one checked. What an
 * agent commits meanwhile waits for the next push. Never with `--force`.
 */
export function pushProject(projectDir: string, board: Board, head: unknown, ask: VisibilityLookup): Promise<GitOutcome> {
  return exclusive(async () => {
    const state = await readGit(projectDir);
    if (state.problem !== null) return { kind: 'refused', message: state.problem };
    if (state.branch === null) return { kind: 'refused', message: t('git is not on a branch: nothing to push.', 'git не на ветке - отправлять нечего.') };
    if (state.upstream === null) {
      return { kind: 'refused', message: t(`Branch ${state.branch} has no upstream. Make the first push in a terminal.`, `У ветки ${state.branch} нет пары на GitHub - первый пуш делается из терминала.`) };
    }
    if (state.head === null || state.head !== head) return { kind: 'changed', message: t('The commits changed while this was open. The list has been read again.', 'Коммиты изменились, пока окно было открыто, - список перечитан.') };
    if (state.ahead.length === 0) return { kind: 'refused', message: t('Nothing to push: everything is already there.', 'Нечего отправлять: всё уже на GitHub.') };
    const exposed = await exposedInCommits(projectDir, state.head, board);
    if (typeof exposed === 'string') {
      return { kind: 'refused', message: t(`Stopped: the commits could not be checked for sensitive cards (${exposed}).`, `Остановлено: не удалось проверить коммиты на закрытые карточки (${exposed}).`) };
    }
    const stop = await exposureRefusal(projectDir, exposed, ask);
    if (stop) return stop;
    const [remote, merge] = await Promise.all([
      git(projectDir, ['config', `branch.${state.branch}.remote`]),
      git(projectDir, ['config', `branch.${state.branch}.merge`]),
    ]);
    const remoteName = remote.ok ? remote.out.trim() : '';
    const mergeRef = merge.ok ? merge.out.trim() : '';
    if (!BRANCH.test(remoteName) || !/^refs\/heads\/(?!-)[\w./-]+$/.test(mergeRef) || mergeRef.includes('..')) {
      return { kind: 'refused', message: t(`The upstream of ${state.branch} is written in a way the board cannot read: "${remoteName}" / "${mergeRef}".`, `Пара ветки ${state.branch} записана в git не так, как доска умеет читать: "${remoteName}" / "${mergeRef}".`) };
    }
    // The token comes from gh: Git Credential Manager would wait for a login window that the server cannot open.
    const run = await git(
      projectDir,
      ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', remoteName, `${state.head}:${mergeRef}`],
      { reads: false, timeout: PUSH_TIMEOUT_MS },
    );
    if (!run.ok) return { kind: 'refused', message: pushRefusal(run.message, run.timedOut) };
    const n = state.ahead.length;
    return { kind: 'done', said: t(`Pushed: ${count(n, ['commit', 'commits'], ['', '', ''])}, branch ${state.branch}.`, `Отправлено на GitHub: ${count(n, ['', ''], ['коммит', 'коммита', 'коммитов'])}, ветка ${state.branch}.`) };
  });
}
