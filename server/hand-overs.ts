// What was said at every hand-over, kept for a later look: who handed the card over, what they did and why, what the review
// found, how each criterion stood at that moment, and what came of it. It is kept in the database of the board (db.ts): nothing
// here is a file somebody has to write, read or commit.

import type { Card, Criterion, Report, TrackId, DataClassId } from '../src/domain/board.ts';
import type { BoardDb, Row } from './db.ts';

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
  /** The reason of a return, or the words an agent quoted to accept, which it could do until 0.10.0. */
  readonly outcome_note: string | null;
  /** Who accepted it or sent it back, on a board that several people work on. Absent where one person works, and where nobody knows. */
  readonly decided_by?: Decider;
  /** Who handed it over by themselves or by their agent, on such a board: an agent hears its person and nobody else. */
  readonly handed_by?: Omit<Decider, 'agent'>;
}

/** `agent`: it was an agent of this person, as when one that checks sends the work back. */
export interface Decider {
  readonly person: string | null;
  readonly yours: boolean;
  readonly agent: string | null;
}

export interface HandedOver extends Partial<Report> {
  readonly at: string;
  readonly agent: string | null;
  readonly model: string | null;
  readonly own_decisions: readonly string[];
}

const lower = (parts: readonly (string | null | undefined)[]) => parts.map((x) => x ?? '').join('\n').toLowerCase();

const FROM = 'FROM hand_overs h JOIN projects p ON p.id = h.project_id WHERE p.tenant_id = 1 AND p.name = ?';

const read = (r: Row): HandOver => {
  const { id: _id, project_id: _project, team_id: _team, card_created_at: _made, words: _words, outcome_by: _by, own_decisions, criteria, ...rest } = r;
  return { ...(rest as unknown as HandOver), own_decisions: JSON.parse(String(own_decisions)) as string[], criteria: JSON.parse(String(criteria)) as Criterion[] };
};

export class HandOvers {
  private readonly db: BoardDb;

  constructor(db: BoardDb) {
    this.db = db;
  }

  add(project: string, card: Card, said: HandedOver): void {
    const { project: id, team } = this.db.owner(project);
    this.db.open()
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

  /** What came of the last hand-over of the card, and which person decided it. `false`: there is none that this could be said about. */
  settle(project: string, card: Card, outcome: Outcome, at: string, note: string | null, by: number | null): boolean {
    const { project: id } = this.db.owner(project);
    const { changes } = this.db.open()
      .prepare(
        `UPDATE hand_overs SET outcome = ?, outcome_at = ?, outcome_note = ?, outcome_by = ?, words = words || ?
         WHERE id = (SELECT max(id) FROM hand_overs WHERE project_id = ? AND card = ? AND card_created_at = ?) AND ${outcome === 'reopened' ? "outcome = 'accepted'" : "(outcome IS NULL OR outcome = 'reopened')"}`,
      )
      .run(outcome, at, note, by, lower(['', note]), id, card.id, card.created_at);
    return Number(changes) > 0;
  }

  /** Hand-overs of the card, the newest first. */
  of(project: string, card: Pick<Card, 'id' | 'created_at'>): HandOver[] {
    return this.db.all(`SELECT h.* ${FROM} AND h.card = ? AND h.card_created_at = ? ORDER BY h.id DESC`, project, card.id, card.created_at).map(read);
  }

  /** Cards whose hand-overs have all these words in one of them. */
  find(project: string, query: string): string[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return this.db.all(`SELECT DISTINCT h.card ${FROM}${' AND instr(h.words, ?) > 0'.repeat(words.length)}`, project, ...words).map((r) => String(r.card));
  }
}
