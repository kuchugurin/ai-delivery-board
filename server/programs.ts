// The programs that the board starts: git and gh.
//
// A PROJECT THAT SOMEBODY HAS DOWNLOADED COULD BRING A git OF ITS OWN, and opening its board would start it. Windows looks for a program in the current
// folder first, and git runs in the folder of a project. And npx puts node_modules/.bin of the folder it is run in first into PATH, on every system. So
// the program is found once, by PATH without such folders, and is started by its full path.

import { accessSync, constants, statSync } from 'node:fs';
import { posix, win32 } from 'node:path';

// For whatever is started by its bare name all the same, here and by those programs themselves: Windows then leaves the current folder out.
if (process.platform === 'win32') process.env.NoDefaultCurrentDirectoryInExePath = '1';

const canStart = (file: string): boolean => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * By PATH, and only by its full paths: "." and an empty entry are the current folder again. What lies in node_modules was brought by a project. Not
 * found: a full path that is nowhere, so that starting it says ENOENT. A bare name would be looked for in PATH again, and "." may be all there is in it.
 */
export function findProgram(name: string, path: string, isThere: (file: string) => boolean = canStart, platform: NodeJS.Platform = process.platform): string {
  const windows = platform === 'win32';
  const folders = windows ? path.split(';').map((x) => x.trim().replace(/^"(.*)"$/, '$1')) : path.split(':');
  const full = folders.filter((x) => (windows ? /^(?:[a-z]:[\\/]|\\\\)/i : /^\//).test(x) && !/(?:^|[\\/])node_modules(?:[\\/]|$)/i.test(x));
  return full.map((x) => (windows ? win32.join(x, `${name}.exe`) : posix.join(x, name))).find(isThere) ?? `${windows ? 'C:\\' : '/'}${name} is not in PATH`;
}

const found = new Map<string, string>();
/** What to give to execFile. */
export function program(name: 'git' | 'gh'): string {
  const known = found.get(name);
  if (known !== undefined && canStart(known)) return known; // installed again meanwhile, it may lie in another place
  const file = findProgram(name, process.env.PATH ?? '');
  found.set(name, file);
  return file;
}

/**
 * For every git that the board starts. The config of a repository can name programs that git then runs by itself, and the board reads a project as soon as
 * it is opened: one that watches the files, one that checks the signature of a commit. A repository made of plain files, with no .git, is none: anybody can
 * put one into a folder. tests/hostile.test.ts sets these traps. Hooks and filters stay for a commit, which is what a person has pressed.
 */
export const CAREFUL: readonly string[] = ['core.fsmonitor=false', 'log.showSignature=false', 'safe.bareRepository=explicit'].flatMap((x) => ['-c', x]);
/** Reading would also put the index in order, and a hook runs after that. */
export const CAREFUL_ENV = { GIT_OPTIONAL_LOCKS: '0' } as const;
/**
 * For a git that only reads. In a repository that says it was cloned in part, git fetches what is missing by itself, and the repository names the
 * program for that. So reading goes to nobody: no protocol is allowed, and a git that knows how does not even try.
 */
export const READING_ENV = { ...CAREFUL_ENV, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' } as const;
