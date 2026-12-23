// Board storage. A tenant is a project folder in the projects root; its board is <project>/board/tasks.json, next to the
// card documents in <project>/docs/pdlc/<id>/, if it has any. A project can read its own file without this board. What was said
// at the hand-overs and the texts of accepted cards are in the database of the board (db.ts).
//
// ONLY THIS FILE KNOWS WHERE A TEXT LIES. A board that was read has every text in its card, and a board that is written loses the
// texts of the accepted ones on the way to the file.
//
// I/O IS SYNCHRONOUS ON PURPOSE: read, command, write run in one piece without `await`, so in single-threaded Node a second
// write cannot slip in between. The files are small, so it costs nothing.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { ACCEPTED_STAGES, BOARD_FILE, PDLC_DIR, Refusal, emptyBoard, localIso, upgradeBoard, validateBoard } from '../src/domain/board.ts';
import type { Board, Card } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { Copies } from './copies.ts';
import { BoardDb } from './db.ts';
import { HandOvers } from './hand-overs.ts';
import { Records, refOf } from './records.ts';
import type { Kept } from './records.ts';
import { USAGE_FILE, emptyLedger, validateLedger } from '../src/domain/economics.ts';
import type { UsageLedger } from '../src/domain/economics.ts';

export interface TenantInfo {
  readonly name: string;
  readonly has_board: boolean;
  readonly cards: number;
  /** The file exists but cannot be read or did not pass the check: the board does not write over it. */
  readonly broken: boolean;
}

export interface BoardMeta {
  readonly tenant: string;
  readonly project_dir: string;
  readonly board_file: string;
  readonly board_exists: boolean;
  /** Which docs/pdlc/<id>/ folders the project already has. */
  readonly pdlc_dirs: string[];
}

const byName = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Write JSON by replacing the whole file: a reader sees the old one or the new one, never half. `mode`: who may read it. */
export function writeJson(path: string, data: unknown, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', ...(mode === undefined ? {} : { mode }) });
  // On Windows an antivirus or an editor may hold the file for a moment, hence a few short retries.
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(tmp, path);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) {
        rmSync(tmp, { force: true });
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

const everyCard = (board: Board): Card[] => [...board.cards, ...board.archive, ...board.trash];

export class Store {
  readonly root: string;
  readonly handOvers: HandOvers;
  private readonly records: Records;

  constructor(
    projectsRoot: string,
    /** In memory only by default: then the texts stay in the board file. */
    readonly db = new BoardDb(),
    private readonly copies = new Copies(null),
  ) {
    this.root = resolve(projectsRoot);
    this.handOvers = new HandOvers(db);
    this.records = new Records(db);
  }

  projectNames(): string[] {
    return readdirSync(this.root, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && (e.isDirectory() || (e.isSymbolicLink() && isDir(join(this.root, e.name)))))
      .map((e) => e.name)
      .sort(byName);
  }

  /** The tenant folder. A name is accepted only if the root has such a folder; no path is built from the name. */
  projectDir(name: string): string {
    if (this.projectNames().includes(name)) return join(this.root, name);
    throw new Refusal('tenant_not_found', t(`There is no project "${name}" in ${this.root}.`, `Проекта "${name}" нет в ${this.root}.`), 404);
  }

  boardPath(name: string): string {
    return join(this.projectDir(name), ...BOARD_FILE.split('/'));
  }

  tenants(): TenantInfo[] {
    return this.projectNames().map((name) => {
      const path = join(this.root, name, ...BOARD_FILE.split('/'));
      if (!existsSync(path)) return { name, has_board: false, cards: 0, broken: false };
      try {
        return { name, has_board: true, cards: this.readFile(path).cards.length, broken: false };
      } catch {
        return { name, has_board: true, cards: 0, broken: true };
      }
    });
  }

  read(name: string): Board {
    return this.withTexts(this.readFile(this.boardPath(name)));
  }

  /** The copies of today, if they are not there yet: of this project, or of all of them when the board starts. */
  copy(names = this.tenants().filter((x) => x.has_board).map((x) => x.name)): void {
    for (const name of names) this.copies.make(name, this.boardPath(name), this.db);
  }

  /** The card is gone for good, and its text goes too. If it cannot, the card is gone all the same. */
  forget(name: string, card: string): void {
    try {
      this.records.drop(name, card);
    } catch (e) {
      console.warn(`  ${this.db.path}: the text of ${card} was not deleted: ${(e as Error).message}`);
    }
  }

  /** The texts come back into their cards. A reference stays where the database has no such text: the card then says so. */
  private withTexts(board: Board): Board {
    const cards = everyCard(board).filter((c) => c.record_ref);
    let texts = new Map<string, string>();
    try {
      texts = this.records.find(cards.map((c) => ({ card: c.id, sha256: c.record_ref?.sha256 ?? '' })));
    } catch (e) {
      console.warn(`  ${(e as Error).message}`); // the rest of the board can be read without it
    }
    for (const card of cards) {
      // A text that somebody wrote into the file is newer than the one it refers to.
      const text = card.record === '' ? texts.get(card.record_ref?.sha256 ?? '') : card.record;
      if (text === undefined) continue;
      card.record = text;
      delete card.record_ref;
    }
    return board;
  }

  /**
   * The board as it goes to the file. The texts are in the database before the file refers to them; the ones that could not be
   * put there stay in the file.
   */
  private withoutTexts(name: string, board: Board): Board {
    if (!this.db.onDisk) return board;
    const accepted = everyCard(board).filter((c) => c.record !== '' && ACCEPTED_STAGES.includes(c.stage));
    const refs = new Map(accepted.map((c) => [c.id, refOf(c.record)]));
    try {
      const at = localIso(new Date());
      const there = this.records.find(accepted.map((c) => ({ card: c.id, sha256: refs.get(c.id)?.sha256 ?? '' })), name);
      const fresh: Kept[] = accepted.filter((c) => !there.has(refs.get(c.id)?.sha256 ?? '')).map((c) => ({ card: c.id, at, text: c.record }));
      if (fresh.length > 0) this.records.put(name, fresh);
    } catch (e) {
      console.warn(`  ${(e as Error).message}`);
      return board;
    }
    const slim = <C extends Card>(cards: readonly C[]): C[] =>
      cards.map((c) => {
        const ref = refs.get(c.id);
        // The reference stands where the text was, for whoever reads the file.
        return ref ? (Object.fromEntries(Object.entries(c).flatMap(([k, v]) => (k === 'record' ? [[k, ''], ['record_ref', ref]] : k === 'record_ref' ? [] : [[k, v]]))) as unknown as C) : c;
      });
    return { ...board, cards: slim(board.cards), archive: slim(board.archive), trash: slim(board.trash) };
  }

  meta(name: string): BoardMeta {
    const dir = this.projectDir(name);
    const file = join(dir, ...BOARD_FILE.split('/'));
    const pdlc = join(dir, ...PDLC_DIR.split('/'));
    const pdlcDirs = isDir(pdlc)
      ? readdirSync(pdlc, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(byName)
      : [];
    return { tenant: name, project_dir: dir, board_file: file, board_exists: existsSync(file), pdlc_dirs: pdlcDirs };
  }

  /**
   * Apply a command to the fresh file and write it. If `baseVersion` does not match, the answer is 409 and nothing is
   * written: the board was changed in another window or by hand, and that must not be overwritten silently.
   * `alongside` runs when the command has passed and only the file is left to write.
   */
  mutate<T>(name: string, baseVersion: unknown, command: (board: Board) => T, alongside?: (board: Board) => void): { board: Board; result: T } {
    if (baseVersion !== undefined && baseVersion !== null && !Number.isInteger(baseVersion)) {
      throw new Refusal('invalid_version', t('base_version must be an integer.', 'base_version - целое число.'), 400);
    }
    const path = this.boardPath(name);
    const board = this.withTexts(this.readFile(path));
    if (baseVersion !== undefined && baseVersion !== null && baseVersion !== board.version) {
      throw new Refusal(
        'stale_version',
        t('The board changed in another window or in the file. This is the fresh version: please try again.', 'Доска изменилась в другом окне или в файле. Показана свежая версия - повторите действие.'),
        409,
      );
    }
    const work = structuredClone(board);
    const result = command(work);
    work.version = board.version + 1;
    this.copy([name]);
    const file = this.withoutTexts(name, work);
    alongside?.(work);
    writeJson(path, file);
    return { board: work, result };
  }

  /** A whole new board, for an import. It does not write over a board that already has cards. */
  create(name: string, board: Board): string {
    const path = this.boardPath(name);
    const existing = this.readFile(path);
    if (existing.cards.length + existing.archive.length + existing.trash.length > 0) {
      throw new Refusal('board_exists', t(`Project "${name}" already has a board with cards (${path}). An import does not write over it.`, `У проекта "${name}" уже есть доска с карточками (${path}) - перенос не пишет поверх.`), 409);
    }
    const problems = validateBoard(board);
    if (problems.length) throw new Refusal('invalid_board', t(`The board did not pass the check: ${problems.join('; ')}`, `Доска не прошла проверку: ${problems.join('; ')}`), 422);
    writeJson(path, this.withoutTexts(name, board));
    return path;
  }

  /** The project's spend log (<project>/board/usage.json). No file means an empty log. */
  readUsage(name: string): UsageLedger {
    const path = join(this.projectDir(name), ...USAGE_FILE.split('/'));
    if (!existsSync(path)) return emptyLedger();
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
      throw new Refusal('broken_usage', t(`${path} is not valid JSON: ${(e as Error).message}. The collector does not write over it.`, `${path} не читается как JSON: ${(e as Error).message}. Сборщик не пишет поверх него.`), 500);
    }
    const problems = validateLedger(raw);
    if (problems.length) throw new Refusal('broken_usage', t(`${path} did not pass the check: ${problems.join('; ')}. The collector does not write over it.`, `${path} не прошёл проверку: ${problems.join('; ')}. Сборщик не пишет поверх него.`), 500);
    return raw as UsageLedger;
  }

  /** Write the spend log, only for a project with a board: the collector does not create board/ in other projects. */
  writeUsage(name: string, ledger: UsageLedger): void {
    if (!existsSync(this.boardPath(name))) throw new Refusal('no_board', t(`Project "${name}" has no board, so no spend log is written.`, `У проекта "${name}" нет доски - журнал расхода не пишется.`), 409);
    writeJson(join(this.projectDir(name), ...USAGE_FILE.split('/')), ledger);
  }

  private readFile(path: string): Board {
    if (!existsSync(path)) return emptyBoard();
    let raw: unknown;
    try {
      // An older schema is read as the current one, and the next write saves it so.
      raw = upgradeBoard(JSON.parse(readFileSync(path, 'utf8')));
    } catch (e) {
      throw new Refusal('broken_file', t(`${path} is not valid JSON: ${(e as Error).message}. The board does not write over it.`, `${path} не читается как JSON: ${(e as Error).message}. Доска не пишет поверх него.`), 500);
    }
    const problems = validateBoard(raw);
    if (problems.length) {
      throw new Refusal('broken_file', t(`${path} did not pass the check: ${problems.join('; ')}. The board does not write over it.`, `${path} не прошёл проверку: ${problems.join('; ')}. Доска не пишет поверх него.`), 500);
    }
    return raw as Board;
  }
}
