// How two boards are known to be one: a card keeps its number and the moment it was made when its board is brought to a server.
import { createHash } from 'node:crypto';

export const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32);
/** The same on both sides, and says nothing about the card. */
export const markOf = (card: string, createdAt: string): string => digest(`${card} ${Date.parse(createdAt)}`);
/** So many of the first cards of a project the server names: they were there when the board was brought. */
export const MARKS = 20;
