// What the tools for agents (mcp-tools.ts) need from a board, whatever keeps it: a file of a project here, a database elsewhere.
// Reads and writes are synchronous: a tool sees one state of the board from its first line to its last.

import type { Board, Card, Gate } from '../src/domain/board.ts';
import type { AgentIdentity } from './activity.ts';
import type { Held } from './claims.ts';
import type { HandOver } from './hand-overs.ts';
import type { PullRef } from './pulls.ts';

export interface HeldBy extends Held {
  /** By the agent that is asking. */
  readonly yours: boolean;
}

export interface Desk {
  readonly project: string;
  read(): Board;
  /** The time a write is marked with. */
  now(): string;
  /** `claim`: the key of the card, when the agent holds it after the write. */
  write<R>(w: { readonly action: string; readonly card?: string }, command: (board: Board, gate: Gate) => R): { readonly board: Board; readonly result: R; readonly claim: string | null };
  held(): Readonly<Record<string, HeldBy>>;
  take(card: string, takeOver: unknown): { readonly card: Card; readonly claim: string };
  leave(card: string): boolean;
  /** What was said at the last hand-over of the card. */
  lastHandOver(card: Card): Pick<HandOver, 'at' | 'agent' | 'solution' | 'review' | 'risks'> | undefined;
  /** `note`: why the state of the pull requests may be old. */
  pulls(cards: readonly Card[]): Promise<{ readonly cards: ReadonlyMap<string, readonly PullRef[]>; readonly note: string | null }>;
}

/** The agent behind a call, as it presents itself. Nobody checks these words. */
export interface Caller {
  readonly agent: AgentIdentity;
  /** The key of the card it holds, if it passed one. */
  readonly claim: string | null;
  /** The conversation, when the agent names it by itself. Not the same as a connection: several talks may share one. */
  readonly conversation: string | null;
  /** The number the client has given to this very call. Claude Code names the same one where it tells what it spent. */
  readonly call?: string | null;
}
