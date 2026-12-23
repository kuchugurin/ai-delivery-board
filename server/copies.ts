// A copy of every board and of the database, once a day, for the last days. It is made before the first write of the day, so it
// shows how things stood when the last working day ended. The copies lie in the folder of the board; KANBAN_COPIES names another place, and
// another disk is a better one: a copy on the same disk is lost together with it.

import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { BoardDb } from './db.ts';
import { localIso } from '../src/domain/board.ts';

export const COPIES_KEPT = 7;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const defaultCopiesDir = (db: string) => resolve(process.env.KANBAN_COPIES ?? join(dirname(db), 'copies'));

export class Copies {
  /** `null`: no copies are made. */
  constructor(
    private readonly dir: string | null,
    private readonly today: () => string = () => localIso(new Date()).slice(0, 10),
  ) {}

  /** If a copy cannot be made, the work goes on: the files themselves are in order. */
  make(project: string, board: string, db: BoardDb): void {
    if (this.dir === null) return;
    const folder = join(this.dir, this.today());
    const isNew = !existsSync(folder);
    this.one(join(folder, `${project}.tasks.json`), board, (to) => copyFileSync(board, to));
    if (db.onDisk) this.one(join(folder, 'board.db'), db.path, (to) => db.copyTo(to));
    if (isNew && existsSync(folder)) this.clear(this.dir);
  }

  private one(copy: string, source: string, write: (to: string) => void): void {
    if (existsSync(copy) || !existsSync(source)) return;
    const tmp = `${copy}.tmp`;
    try {
      mkdirSync(dirname(copy), { recursive: true, mode: 0o700 });
      rmSync(tmp, { force: true });
      write(tmp);
      renameSync(tmp, copy);
    } catch (e) {
      console.warn(`  ${source}: no copy was made: ${(e as Error).message}`);
    }
  }

  private clear(dir: string): void {
    try {
      const days = readdirSync(dir).filter((name) => DAY_RE.test(name)).sort();
      for (const day of days.slice(0, -COPIES_KEPT)) rmSync(join(dir, day), { recursive: true, force: true });
    } catch (e) {
      console.warn(`  ${dir}: old copies were not removed: ${(e as Error).message}`);
    }
  }
}
