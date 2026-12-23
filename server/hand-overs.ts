// What was said at every hand-over, kept for a later look: who handed the card over, what they did and why, what the review
// found, how each criterion stood at that moment, and what came of it. One SQLite file for all projects, next to the settings
// of the board and not in the projects: nothing here is a file somebody has to write, read or commit.
//
// THE OWNER OF THE DATA IS A TEAM. A tenant (an organisation) has teams, teams work on projects, and a hand-over belongs to a
// project and to the team that made it. The board has one user today, so there is one tenant with one team, made at the first
// write. What the API calls a tenant is a project here: that name came first.

import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../src/domain/board.ts';
import type { Card, Criterion, Report, TrackId, DataClassId } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';

/** `reopened` was accepted first and taken back later. */
export type Outcome = 'accepted' | 'returned' | 'reopened';

export interface HandOver extends Report {
  readonly card: string;
  readonly at: string;
  /** Who handed over; `null` for a human, an empty string for an agent that did not say its name. */
  readonly agent: string | null;
  readonly model: string | null;
  readonly title: string;
  readonly track: TrackId;
  readonly data_class: DataClassId;
  readonly own_decisions: readonly string[];
  /** As they stood at the hand-over. */
  readonly criteria: readonly Criterion[];
  readonly outcome: Outcome | null;
  readonly outcome_at: string | null;
  /** The reason of a return, or the words an agent quoted to accept. */
  readonly outcome_note: string | null;
}

export interface HandedOver extends Partial<Report> {
  readonly at: string;
  readonly agent: string | null;
  readonly model: string | null;
  readonly own_decisions: readonly string[];
}

export const defaultDbPath = () => resolve(process.env.KANBAN_DB ?? 'data/board.db');

const DAY = 86_400_000;

const SCHEMA = `
  CREATE TABLE tenants (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE teams (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants, name TEXT NOT NULL, UNIQUE (tenant_id, name));
  CREATE TABLE projects (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants, name TEXT NOT NULL, UNIQUE (tenant_id, name));
  CREATE TABLE team_projects (team_id INTEGER NOT NULL REFERENCES teams, project_id INTEGER NOT NULL REFERENCES projects, PRIMARY KEY (team_id, project_id)) WITHOUT ROWID;
  CREATE TABLE hand_overs (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects,
    team_id INTEGER NOT NULL REFERENCES teams,
    card TEXT NOT NULL,
    card_created_at TEXT NOT NULL,
    at TEXT NOT NULL,
    agent TEXT,
    model TEXT,
    title TEXT NOT NULL,
    track TEXT NOT NULL,
    data_class TEXT NOT NULL,
    solution TEXT,
    review TEXT,
    risks TEXT,
    own_decisions TEXT NOT NULL,
    criteria TEXT NOT NULL,
    outcome TEXT CHECK (outcome IN ('accepted', 'returned', 'reopened')),
    outcome_at TEXT,
    outcome_note TEXT,
    -- Everything above that a human may look for, in lower case: SQLite folds the case of Latin letters only.
    words TEXT NOT NULL
  );
  CREATE INDEX hand_overs_card ON hand_overs (project_id, card, id);
  PRAGMA user_version = 1;
`;

const lower = (parts: readonly (string | null | undefined)[]) => parts.map((x) => x ?? '').join('\n').toLowerCase();

const FROM = 'FROM hand_overs h JOIN projects p ON p.id = h.project_id WHERE p.tenant_id = 1 AND p.name = ?';

type Row = Record<string, string | number | null>;

const read = (r: Row): HandOver => {
  const { id: _id, project_id: _project, team_id: _team, card_created_at: _made, words: _words, own_decisions, criteria, ...rest } = r;
  return { ...(rest as unknown as HandOver), own_decisions: JSON.parse(String(own_decisions)) as string[], criteria: JSON.parse(String(criteria)) as Criterion[] };
};

export class HandOvers {
  private db: DatabaseSync | null = null;

  /** In memory only by default. The file appears with the first hand-over, not with the first look. */
  constructor(private readonly path: string = ':memory:') {}

  private get onDisk(): boolean {
    return this.path !== ':memory:';
  }

  private open(): DatabaseSync {
    if (this.db) return this.db;
    let db: DatabaseSync | null = null;
    try {
      // Not an import: Node says that its SQLite is experimental, and there is no need to hear it before the first use.
      const { DatabaseSync: Db } = process.getBuiltinModule('node:sqlite');
      if (this.onDisk) mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      db = new Db(this.path, { timeout: 3000 });
      const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
      if (version > 1) throw new Error(t('it was made by a newer version of the board', 'её создала более новая версия доски'));
      if (version === 0) db.exec(`BEGIN IMMEDIATE; ${SCHEMA} COMMIT;`);
      return (this.db = db);
    } catch (e) {
      db?.close(); // or Windows would not let the human replace it while the board runs
      throw new Refusal('broken_db', t(`${this.path} cannot be opened: ${(e as Error).message}. The board does not write over it.`, `${this.path} не открывается: ${(e as Error).message}. Доска не пишет поверх неё.`), 500);
    }
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  /** One copy next to the file, not older than a day. If it cannot be made, the work goes on: the file itself is in order. */
  private copy(): void {
    if (!this.onDisk || !existsSync(this.path)) return;
    const copy = `${this.path}.copy`;
    try {
      if (existsSync(copy) && Date.now() - statSync(copy).mtimeMs < DAY) return;
      rmSync(`${copy}.tmp`, { force: true });
      this.open().prepare('VACUUM INTO ?').run(`${copy}.tmp`);
      renameSync(`${copy}.tmp`, copy);
    } catch (e) {
      console.warn(`  ${this.path}: no copy was made: ${(e as Error).message}`);
    }
  }

  /** Changes that become true together with the board file: `commit` after it is written, `rollback` if it was not. */
  begin(): { commit: () => void; rollback: () => void } {
    this.copy();
    const db = this.open();
    db.exec('BEGIN IMMEDIATE');
    return { commit: () => db.exec('COMMIT'), rollback: () => db.exec('ROLLBACK') };
  }

  /** The project and its team; both are made when they are met for the first time. */
  private owner(project: string): { project: number; team: number } {
    const db = this.open();
    const idOf = (sql: string, ...values: (string | number)[]) => Number((db.prepare(sql).get(...values) as { id: number }).id);
    db.exec("INSERT OR IGNORE INTO tenants (id, name) VALUES (1, 'default'); INSERT OR IGNORE INTO teams (id, tenant_id, name) VALUES (1, 1, 'default');");
    db.prepare('INSERT OR IGNORE INTO projects (tenant_id, name) VALUES (1, ?)').run(project);
    const id = idOf('SELECT id FROM projects WHERE tenant_id = 1 AND name = ?', project);
    db.prepare('INSERT OR IGNORE INTO team_projects (team_id, project_id) SELECT 1, ? WHERE NOT EXISTS (SELECT 1 FROM team_projects WHERE project_id = ?)').run(id, id);
    return { project: id, team: idOf('SELECT min(team_id) AS id FROM team_projects WHERE project_id = ?', id) };
  }

  add(project: string, card: Card, said: HandedOver): void {
    const { project: id, team } = this.owner(project);
    this.open()
      .prepare(
        `INSERT INTO hand_overs (project_id, team_id, card, card_created_at, at, agent, model, title, track, data_class, solution, review, risks, own_decisions, criteria, words)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id, team, card.id, card.created_at, said.at, said.agent, said.model, card.title, card.track, card.data_class,
        said.solution ?? null, said.review ?? null, said.risks ?? null, JSON.stringify(said.own_decisions), JSON.stringify(card.criteria),
        lower([card.title, said.agent, said.solution, said.review, said.risks, ...said.own_decisions, ...card.criteria.flatMap((c) => [c.text, c.result])]),
      );
  }

  /** What came of the last hand-over of the card. `false`: there is none that this could be said about. */
  settle(project: string, card: Card, outcome: Outcome, at: string, note: string | null): boolean {
    const { project: id } = this.owner(project);
    const { changes } = this.open()
      .prepare(
        `UPDATE hand_overs SET outcome = ?, outcome_at = ?, outcome_note = ?, words = words || ?
         WHERE id = (SELECT max(id) FROM hand_overs WHERE project_id = ? AND card = ? AND card_created_at = ?) AND ${outcome === 'reopened' ? "outcome = 'accepted'" : "(outcome IS NULL OR outcome = 'reopened')"}`,
      )
      .run(outcome, at, note, lower(['', note]), id, card.id, card.created_at);
    return Number(changes) > 0;
  }

  /** Without the file there is nothing to read, and looking does not create it. */
  private all(sql: string, ...values: string[]): Row[] {
    return this.onDisk && !existsSync(this.path) ? [] : (this.open().prepare(sql).all(...values) as Row[]);
  }

  /** Hand-overs of the card, the newest first. */
  of(project: string, card: Pick<Card, 'id' | 'created_at'>): HandOver[] {
    return this.all(`SELECT h.* ${FROM} AND h.card = ? AND h.card_created_at = ? ORDER BY h.id DESC`, project, card.id, card.created_at).map(read);
  }

  /** Cards whose hand-overs have all these words in one of them. */
  find(project: string, query: string): string[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return this.all(`SELECT DISTINCT h.card ${FROM}${' AND instr(h.words, ?) > 0'.repeat(words.length)}`, project, ...words).map((r) => String(r.card));
  }
}
