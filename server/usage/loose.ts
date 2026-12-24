// Work outside the projects of the board. Of it the board keeps one number, how many tokens a session took and on which day it ended: with it "My costs"
// can say which part of all the work it knows about, and which part of a subscription it took. No folder, no name, no model.
import type { BoardDb } from '../db.ts';

export interface LooseSession {
  readonly key: string;
  readonly day: string;
  readonly tokens: number;
}

/** `read`: sessions whose logs are here. What was kept of them is replaced; what has lost its log stays. */
export function keepLoose(db: BoardDb, read: ReadonlySet<string>, sessions: readonly LooseSession[]): void {
  const had = new Map(db.all('SELECT session, day, tokens FROM usage_loose WHERE tenant_id = 1').map((r) => [String(r.session), `${r.day} ${r.tokens}`]));
  const now = new Map(sessions.map((s) => [s.key, s]));
  const gone = [...had.keys()].filter((key) => read.has(key) && !now.has(key));
  const fresh = sessions.filter((s) => had.get(s.key) !== `${s.day} ${s.tokens}`);
  if (gone.length + fresh.length === 0) return;
  db.start();
  const { commit, rollback } = db.begin();
  try {
    const drop = db.open().prepare('DELETE FROM usage_loose WHERE tenant_id = 1 AND session = ?');
    for (const key of gone) drop.run(key);
    const put = db.open().prepare('INSERT OR REPLACE INTO usage_loose (tenant_id, session, day, tokens) VALUES (1, ?, ?, ?)');
    for (const s of fresh) put.run(s.key, s.day, s.tokens);
    commit();
  } catch (e) {
    rollback();
    throw e;
  }
}

/** By the day and the program: the key of a session begins with it. */
export const looseDays = (db: BoardDb): { day: string; harness: string; tokens: number }[] =>
  db
    .all("SELECT day, substr(session, 1, instr(session, ':') - 1) AS harness, sum(tokens) AS tokens FROM usage_loose WHERE tenant_id = 1 GROUP BY 1, 2 ORDER BY 1, 2")
    .map((r) => ({ day: String(r.day), harness: String(r.harness), tokens: Number(r.tokens) }));
