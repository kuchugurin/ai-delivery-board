// Fingerprints that a computer and a server make alike: of a card, of a session, of the address of a person. They travel instead of the thing itself.
import { createHash } from 'node:crypto';

export const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32);
/** `claude-code:<session>`. Nobody finds the log by it, and the same session is the same everywhere. */
export const fingerprint = (key: string): string => `${key.split(':', 1)[0]}:${digest(key)}`;
/** The address of a person as the server compares it. */
export const printOf = (email: string): string => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
/** How two boards are known to be one: a card keeps its number and the moment it was made when its board is brought to a server. */
export const markOf = (card: string, createdAt: string): string => digest(`${card} ${Date.parse(createdAt)}`);
/** So many of the first cards of a project the server names: they were there when the board was brought. */
export const MARKS = 20;
