// The texts of accepted cards. While a card is worked on, its text (`record`) lies in the board file with everything else. When
// the work is accepted the text moves here, and the file keeps a reference to it: accepted texts were four fifths of a big board,
// and each of them was written again with every change of any card.
//
// A TEXT IS FOUND BY ITS SHA-256, so what the reference names cannot turn into another text. A new version of a text is a new
// line and the old one stays: an older board file, taken back from git, still finds its texts.

import { createHash } from 'node:crypto';
import type { RecordRef } from '../src/domain/board.ts';
import type { BoardDb } from './db.ts';

export interface Kept {
  readonly card: string;
  readonly at: string;
  readonly text: string;
}

export const refOf = (text: string): RecordRef => ({ in: 'board.db', sha256: createHash('sha256').update(text).digest('hex'), chars: text.length });

export class Records {
  constructor(private readonly db: BoardDb) {}

  /**
   * The texts that these references name, by sha256. To read, in any project of the tenant: a project folder may have been renamed.
   * To write, in the project itself: a text that only another project keeps would go away with the card of that project.
   */
  find(refs: readonly { readonly card: string; readonly sha256: string }[], project?: string): Map<string, string> {
    if (refs.length === 0) return new Map();
    const rows = this.db.all(
      `SELECT r.sha256, r.text FROM json_each(?) j JOIN records r ON r.card = j.value ->> 'card' AND r.sha256 = j.value ->> 'sha256'
       JOIN projects p ON p.id = r.project_id WHERE p.tenant_id = 1${project === undefined ? '' : ' AND p.name = ?'}`,
      JSON.stringify(refs.map(({ card, sha256 }) => ({ card, sha256 }))),
      ...(project === undefined ? [] : [project]),
    );
    return new Map(rows.map((r) => [String(r.sha256), String(r.text)]));
  }

  /** All of them or none. */
  put(project: string, texts: readonly Kept[]): void {
    const change = this.db.begin();
    try {
      const { project: id, team } = this.db.owner(project);
      const add = this.db.open().prepare('INSERT OR IGNORE INTO records (project_id, team_id, card, sha256, at, text) VALUES (?, ?, ?, ?, ?, ?)');
      for (const { card, at, text } of texts) add.run(id, team, card, refOf(text).sha256, at, text);
      change.commit();
    } catch (e) {
      change.rollback();
      throw e;
    }
  }

  /** The card was deleted for good, and so is every version of its text. */
  drop(project: string, card: string): void {
    if (this.db.all('SELECT 1 FROM records r JOIN projects p ON p.id = r.project_id WHERE p.tenant_id = 1 AND p.name = ? AND r.card = ? LIMIT 1', project, card).length === 0) return;
    this.db.open().prepare('DELETE FROM records WHERE card = ? AND project_id = (SELECT id FROM projects WHERE tenant_id = 1 AND name = ?)').run(card, project);
  }
}
