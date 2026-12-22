// Artifacts of a card on disk: <project>/docs/pdlc/<id>/design.md and the others from ARTIFACTS (src/domain/board.ts).
// A file counts as finished when it has real text and no TODO left from the template. This checks that the step was
// written down, not that it was done well: judging that is the reviewer's job in Verify.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t, lang } from '../src/i18n/index.ts';
import { PDLC_DIR, Refusal, artifactsFor } from '../src/domain/board.ts';
import type { ArtifactFile, ArtifactState, Board, Card } from '../src/domain/board.ts';
import { READ, withFile } from './open-file.ts';

const MIN_CHARS = 200;
const MAX_BYTES = 1024 * 1024;
const TEMPLATES = fileURLToPath(new URL('../templates/pdlc/', import.meta.url));

export interface Artifact {
  readonly file: ArtifactFile;
  readonly state: ArtifactState;
}

function stateOf(path: string): ArtifactState {
  try {
    const text = withFile(path, READ, (fd, st) => (st.isFile() && st.size <= MAX_BYTES ? readFileSync(fd, 'utf8') : null));
    if (text === null) return 'missing';
    return /\bTODO\b/.test(text) || text.replace(/\s+/g, '').length < MIN_CHARS ? 'draft' : 'ok';
  } catch {
    return 'missing';
  }
}

export function artifactsOf(projectDir: string, card: Pick<Card, 'id' | 'track' | 'data_class'>): Artifact[] {
  return artifactsFor(card).map((a) => ({ file: a.file, state: stateOf(join(projectDir, ...PDLC_DIR.split('/'), card.id, a.file)) }));
}

/** Every artifact file that is finished, whatever the track asks for: an edit may be changing the track right now. */
export function finishedArtifacts(projectDir: string, id: string): string[] {
  return artifactsOf(projectDir, { id, track: 'full', data_class: 'internal' }).filter((a) => a.state === 'ok').map((a) => a.file);
}

/** For the page: artifacts of every card on the board that needs any. */
export const boardArtifacts = (projectDir: string, board: Board): Record<string, Artifact[]> =>
  Object.fromEntries(board.cards.map((c) => [c.id, artifactsOf(projectDir, c)] as const).filter(([, list]) => list.length > 0));

/** Put templates in place of the missing artifacts. Existing files are never touched. Returns the names of the new ones. */
export function scaffoldArtifacts(projectDir: string, card: Card): string[] {
  const dir = join(projectDir, ...PDLC_DIR.split('/'), card.id);
  // A link on the way may lead out of the project, so look where the nearest existing folder really is, before making any.
  let there = dir;
  while (!existsSync(there)) there = dirname(there);
  const inside = relative(realpathSync.native(resolve(projectDir)), realpathSync.native(there));
  if (inside.startsWith('..') || isAbsolute(inside)) {
    throw new Refusal('file_outside', t('The documents folder leads outside the project.', 'Папка документов ведёт за пределы проекта.'), 403);
  }
  mkdirSync(dir, { recursive: true });
  const made: string[] = [];
  for (const { file } of artifactsFor(card)) {
    const template = readFileSync(join(TEMPLATES, lang(), file), 'utf8').replaceAll('{{id}}', () => card.id);
    try {
      writeFileSync(join(dir, file), template, { encoding: 'utf8', flag: 'wx' });
      made.push(file);
    } catch (e) {
      // There already: it is the author's, and it stays as it is.
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  return made;
}
