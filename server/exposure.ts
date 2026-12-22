// The publication gate: what is on the board must not reach a public repository by a press of a button.
//
// A board file is committed with the code, and cards of class `confidential` or `personal` carry their text in it. So
// before a commit or a push from the board we find out who can see the remote. A PUBLIC remote, or one we could not find
// out about, closes the gate: not knowing counts as public.
//
// NETWORK: GitHub is asked (`gh repo view`) only when there is something to protect, and only for the repository's own
// visibility. For another host say it yourself: `git config kanban.visibility private` in the project.

import { execFile } from 'node:child_process';
import { ACTIVITY_FILE, BOARD_FILE, isSensitive, upgradeBoard } from '../src/domain/board.ts';
import type { Board } from '../src/domain/board.ts';
import { USAGE_FILE } from '../src/domain/economics.ts';
import { t } from '../src/i18n/index.ts';

export type Visibility = 'private' | 'public' | 'unknown';
/** Asks the host about `owner/name`. Tests put their own in. */
export type VisibilityLookup = (repo: string) => Promise<Visibility>;

/** Files of the board that name agent sessions and spend. They stay out of a repository others can read. */
export const LOCAL_FILES: readonly string[] = [USAGE_FILE, ACTIVITY_FILE];

const GITHUB = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([A-Za-z0-9][\w-]*\/[\w.-]+?)(?:\.git)?\/?$/;
const NETWORK = /^[a-z][a-z0-9+.-]*:\/\/|^[^/\\]+@[^/\\]+:/i;

const gitSays = (dir: string, args: readonly string[]): Promise<string | null> =>
  new Promise((done) => {
    execFile('git', [...args], { cwd: dir, timeout: 15_000, windowsHide: true }, (error, stdout) => done(error ? null : stdout.trim()));
  });

const OFF = /^(?:off|false|no|0)$/i;

/**
 * The GitHub repository of a project, by its remote `origin`; `null` if it has none, or `git config kanban.pulls off` asks to
 * leave it alone. `whole`: the project is the whole repository and not a folder in it.
 */
export async function githubRepo(dir: string): Promise<{ readonly repo: string; readonly whole: boolean } | null> {
  const [off, prefix, origin] = await Promise.all([
    gitSays(dir, ['config', 'kanban.pulls']),
    gitSays(dir, ['rev-parse', '--show-prefix']),
    gitSays(dir, ['remote', 'get-url', 'origin']),
  ]);
  if (OFF.test(off ?? '') || prefix === null || origin === null) return null;
  const repo = GITHUB.exec(origin)?.[1];
  return repo === undefined ? null : { repo, whole: prefix === '' };
}

export const askGitHub: VisibilityLookup = (repo) =>
  new Promise((done) => {
    execFile('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility'], { timeout: 15_000, windowsHide: true }, (error, stdout) => {
      const said = error ? '' : stdout.trim().toUpperCase();
      // INTERNAL is visible to a whole company, which is still more people than a personal data card allows.
      done(said === 'PRIVATE' ? 'private' : said === 'PUBLIC' || said === 'INTERNAL' ? 'public' : 'unknown');
    });
  });

/** The widest audience among the remotes. No remote or a folder on this disk is private: nobody else sees it. */
export async function visibilityOf(urls: readonly string[], declared: string | null, ask: VisibilityLookup): Promise<Visibility> {
  let widest: Visibility = 'private';
  for (const url of new Set(urls)) {
    const github = GITHUB.exec(url)?.[1];
    const file = /^file:\/\//i.test(url);
    let v: Visibility;
    if (github) v = await ask(github);
    else if (file || !NETWORK.test(url)) v = 'private';
    else v = 'unknown';
    // A declaration fills a gap in our knowledge; it does not overrule a host that answered "public".
    if (v === 'unknown' && declared === 'private') v = 'private';
    if (v === 'public') return 'public';
    if (v === 'unknown') widest = 'unknown';
  }
  return widest;
}

/** Ids of cards, on the board or off it, whose text must not be published. */
export function sensitiveCards(raw: unknown): string[] {
  const board = upgradeBoard(raw) as Partial<Board> | null;
  return [...(board?.cards ?? []), ...(board?.archive ?? []), ...(board?.trash ?? [])].filter(isSensitive).map((c) => c.id);
}

export interface Exposed {
  readonly cards: readonly string[];
  readonly files: readonly string[];
}

export const isExposed = (e: Exposed): boolean => e.cards.length + e.files.length > 0;

export function exposureMessage(e: Exposed, v: Visibility): string {
  const shown = e.cards.slice(0, 5).join(', ') + (e.cards.length > 5 ? ', …' : '');
  const what = [
    e.cards.length ? t(`${BOARD_FILE} holds confidential or personal cards: ${shown}`, `в ${BOARD_FILE} есть карточки с конфиденциальными или персональными данными: ${shown}`) : '',
    e.files.length ? t(`session ids and spend are in ${e.files.join(', ')}`, `ID сессий и расходы лежат в ${e.files.join(', ')}`) : '',
  ].filter(Boolean).join('; ');
  const why =
    v === 'public'
      ? t('Others can read this repository', 'Этот репозиторий могут читать другие')
      : t('It is not known who can read this repository (if it is private: git config kanban.visibility private)', 'Неизвестно, кто может читать этот репозиторий (если он закрытый: git config kanban.visibility private)');
  return t(`Stopped. ${why}, and ${what}.`, `Остановлено. ${why}, а ${what}.`);
}
