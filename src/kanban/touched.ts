// What the line "The agent has changed the checks" by the "Accept" button is made of: the pull requests of the card, and on one's own computer the files
// that are ready to commit. The rule itself is in domain/touched.ts.
import { ACCEPTED_STAGES } from '../domain/board';
import type { Card } from '../domain/board';
import type { TouchedFile } from '../domain/touched';
import type { CommitState, PullsReport } from '../api/client';
import { changedOf } from './waiting';

export interface TouchedHere extends TouchedFile {
  /** The page with the difference, when there is one. */
  readonly look?: string;
}
export interface TouchedLine {
  readonly files: readonly TouchedHere[];
  readonly count: number;
  /** Of some of the work it could not be seen. */
  readonly unknown: boolean;
}

/** `null`: there is nothing to say. Of an accepted card only the code that came after the acceptance is asked about. */
export function touchedLine(card: Pick<Card, 'id' | 'stage'>, pulls: PullsReport | null, commit: CommitState | undefined): TouchedLine | null {
  const accepted = ACCEPTED_STAGES.includes(card.stage);
  const from = accepted ? changedOf(card, pulls) : (pulls?.cards[card.id] ?? []).filter((p) => p.state !== 'closed');
  const parts = from.flatMap((p) => (p.touched ? [{ ...p.touched, look: p.look ?? `${p.url}/files` }] : []));
  const staged = !accepted && commit?.kind === 'ready' ? commit.touched : undefined;
  // The files that are ready to commit are often the same ones as in the pull request: a name is said once.
  const files = new Map<string, TouchedHere>();
  for (const f of staged?.files ?? []) files.set(f.path, f);
  for (const { look, files: some } of parts) for (const f of some) files.set(f.path, { ...f, look });
  const cut = [...parts, ...(staged ? [staged] : [])].reduce((n, x) => n + x.count - x.files.length, 0);
  const unknown = from.some((p) => p.touched === null);
  return files.size === 0 && !unknown ? null : { files: [...files.values()], count: files.size + cut, unknown };
}

/** "order.test.ts": the folder is in the hint. */
export const nameOf = (path: string): string => path.split('/').at(-1) ?? path;
