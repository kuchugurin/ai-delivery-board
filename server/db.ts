// The database of the board: one SQLite file for all projects, next to the settings of the board and not in the projects. It
// keeps what was said at the hand-overs (hand-overs.ts), the texts of accepted cards (records.ts), and what the prices were (prices.ts).
//
// WHOSE THE DATA IS AND WHO MAY SEE IT is in the tables from the start. A tenant (an organisation) has people and teams; a
// person has a role in a team, a team has a role in a project, and a person may do in a project what both allow
// (`project_access`). The keys hold the border between tenants: a team cannot be given a person or a project of another one.
// The board has one user today, so there is one tenant, one team and one person, made at the first write; nobody else can sign
// in yet, and `project_access` is not asked. What the API calls a tenant is a project here: that name came first.

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { home } from './home.ts';

export const defaultDbPath = () => resolve(process.env.KANBAN_DB ?? home('data', 'board.db'));

/** The person who signs in on the board page. */
export const OWNER = 1;

/** Each step takes the file from the version of its index to the next one. A step that was released is not changed. */
const STEPS = [
  `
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
  `,
  `
  CREATE UNIQUE INDEX teams_of_tenant ON teams (tenant_id, id);
  CREATE UNIQUE INDEX projects_of_tenant ON projects (tenant_id, id);

  -- viewer: sees. member: works on cards, and so do the agents of this person. lead: accepts the work, deletes, sets the limits.
  CREATE TABLE roles (name TEXT PRIMARY KEY, rank INTEGER NOT NULL UNIQUE) WITHOUT ROWID;
  INSERT INTO roles VALUES ('viewer', 1), ('member', 2), ('lead', 3);

  -- An admin manages people, teams and what they may do. It gives no right to see the projects.
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL REFERENCES tenants,
    name TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0 CHECK (admin IN (0, 1)),
    disabled_at TEXT,
    UNIQUE (tenant_id, id)
  );
  CREATE TABLE team_members (
    tenant_id INTEGER NOT NULL,
    team_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL REFERENCES roles,
    PRIMARY KEY (team_id, user_id),
    FOREIGN KEY (tenant_id, team_id) REFERENCES teams (tenant_id, id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
  ) WITHOUT ROWID;

  ALTER TABLE team_projects RENAME TO team_projects_1;
  CREATE TABLE team_projects (
    tenant_id INTEGER NOT NULL,
    team_id INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    -- The most that this team may do in this project.
    role TEXT NOT NULL REFERENCES roles,
    PRIMARY KEY (team_id, project_id),
    FOREIGN KEY (tenant_id, team_id) REFERENCES teams (tenant_id, id),
    FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id)
  ) WITHOUT ROWID;
  INSERT INTO team_projects SELECT p.tenant_id, o.team_id, o.project_id, 'lead' FROM team_projects_1 o JOIN projects p ON p.id = o.project_id;
  DROP TABLE team_projects_1;

  CREATE VIEW project_access AS
    SELECT p.tenant_id, p.project_id, m.user_id, max(min(mr.rank, pr.rank)) AS rank
    FROM team_projects p
    JOIN team_members m ON m.team_id = p.team_id
    JOIN users u ON u.id = m.user_id AND u.disabled_at IS NULL
    JOIN roles mr ON mr.name = m.role
    JOIN roles pr ON pr.name = p.role
    GROUP BY p.project_id, m.user_id;

  -- Who accepted or returned the work. Empty for an agent that quoted a word of the human, and for what was decided before.
  ALTER TABLE hand_overs ADD COLUMN outcome_by INTEGER REFERENCES users;

  CREATE TABLE records (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects,
    team_id INTEGER NOT NULL REFERENCES teams,
    card TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    at TEXT NOT NULL,
    text TEXT NOT NULL,
    UNIQUE (project_id, card, sha256)
  );
  CREATE INDEX records_text ON records (card, sha256);
  `,
  `
  -- What holds from a day on: YYYY-MM-DD, or '' for always. A day that has a price keeps it.
  CREATE TABLE model_prices (
    tenant_id INTEGER NOT NULL REFERENCES tenants,
    name TEXT NOT NULL,
    since TEXT NOT NULL,
    set_at TEXT NOT NULL,
    -- Dollars for a million tokens.
    input REAL NOT NULL,
    cache_write_5m REAL NOT NULL,
    cache_write_1h REAL NOT NULL,
    cache_read REAL NOT NULL,
    output REAL NOT NULL,
    PRIMARY KEY (tenant_id, name, since)
  ) WITHOUT ROWID;
  CREATE TABLE subscriptions (
    tenant_id INTEGER NOT NULL REFERENCES tenants,
    -- The agent program.
    name TEXT NOT NULL,
    since TEXT NOT NULL,
    set_at TEXT NOT NULL,
    -- 0: there is no subscription any more.
    month_usd REAL NOT NULL CHECK (month_usd >= 0),
    PRIMARY KEY (tenant_id, name, since)
  ) WITHOUT ROWID;
  -- Work outside the projects of the board: only how much of it there was.
  CREATE TABLE usage_loose (
    tenant_id INTEGER NOT NULL REFERENCES tenants,
    session TEXT NOT NULL,
    day TEXT NOT NULL,
    tokens INTEGER NOT NULL CHECK (tokens > 0),
    PRIMARY KEY (tenant_id, session)
  ) WITHOUT ROWID;
  `,
];

const START = `
  INSERT OR IGNORE INTO tenants (id, name) VALUES (1, 'default');
  INSERT OR IGNORE INTO teams (id, tenant_id, name) VALUES (1, 1, 'default');
  INSERT OR IGNORE INTO users (id, tenant_id, name, admin) VALUES (${OWNER}, 1, 'default', 1);
  INSERT OR IGNORE INTO team_members (tenant_id, team_id, user_id, role) VALUES (1, 1, ${OWNER}, 'lead');
`;

export type Row = Record<string, string | number | null>;

export class BoardDb {
  readonly path: string;
  private db: DatabaseSync | null = null;

  /** In memory only by default. The file appears with the first thing to keep, not with the first look. */
  constructor(path: string = ':memory:') {
    this.path = path;
  }

  get onDisk(): boolean {
    return this.path !== ':memory:';
  }

  open(): DatabaseSync {
    if (this.db) return this.db;
    let db: DatabaseSync | null = null;
    try {
      // Not an import: Node says that its SQLite is experimental, and there is no need to hear it before the first use.
      const { DatabaseSync: Db } = process.getBuiltinModule('node:sqlite');
      if (this.onDisk) mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      db = new Db(this.path, { timeout: 3000 });
      const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
      if (version > STEPS.length) throw new Error(t('it was made by a newer version of the board', 'её создала более новая версия доски'));
      if (version < STEPS.length) db.exec(`BEGIN IMMEDIATE; ${STEPS.slice(version).join('')} PRAGMA user_version = ${STEPS.length}; COMMIT;`);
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

  /** Without the file there is nothing to read, and looking does not create it. */
  all(sql: string, ...values: (string | number)[]): Row[] {
    return this.onDisk && !existsSync(this.path) ? [] : (this.open().prepare(sql).all(...values) as Row[]);
  }

  /** Changes that become true together: `commit` or `rollback`. */
  begin(): { commit: () => void; rollback: () => void } {
    const db = this.open();
    db.exec('BEGIN IMMEDIATE');
    return { commit: () => db.exec('COMMIT'), rollback: () => db.exec('ROLLBACK') };
  }

  /** The one who works here: made before the first thing that belongs to them. */
  start(): void {
    this.open().exec(START);
  }

  /** The project and its team; both are made when they are met for the first time. */
  owner(project: string): { project: number; team: number } {
    const db = this.open();
    const idOf = (sql: string, ...values: (string | number)[]) => Number((db.prepare(sql).get(...values) as { id: number }).id);
    this.start();
    db.prepare('INSERT OR IGNORE INTO projects (tenant_id, name) VALUES (1, ?)').run(project);
    const id = idOf('SELECT id FROM projects WHERE tenant_id = 1 AND name = ?', project);
    db.prepare("INSERT OR IGNORE INTO team_projects (tenant_id, team_id, project_id, role) SELECT 1, 1, ?, 'lead' WHERE NOT EXISTS (SELECT 1 FROM team_projects WHERE project_id = ?)").run(id, id);
    return { project: id, team: idOf('SELECT min(team_id) AS id FROM team_projects WHERE project_id = ?', id) };
  }

  /** A whole copy in a new file, also while the board works. */
  copyTo(file: string): void {
    this.open().prepare('VACUUM INTO ?').run(file);
  }
}
