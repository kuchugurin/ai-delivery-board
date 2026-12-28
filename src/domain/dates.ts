// The dates of a project in a few lines: what the scale of all the projects draws. The page of one project counts the same from its board; here only what is needed for a row is taken
// out of it, because the boards themselves are not sent for that. No text of a card is in it.
import { goesOn } from './board.ts';
import type { Board, Milestone } from './board.ts';
import { forecastsOf } from './outlook.ts';
import type { Forecast } from './outlook.ts';
import { inOrder, partsOf, standingOf } from './timeline.ts';
import type { Standing } from './timeline.ts';

/** A milestone that goes on. */
export interface DateAhead extends Pick<Milestone, 'id' | 'title' | 'due'> {
  readonly standing: Standing;
  /** How many of its cards are not accepted. */
  readonly open: number;
  readonly forecast: Forecast | null;
}
export interface ProjectDates {
  readonly project: string;
  /** In the order of their days, never empty. */
  readonly dates: readonly DateAhead[];
  /** What waits for the person who asks, as on the button of that project. A board in a folder leaves out code that came after the acceptance: GitHub is not asked about every project. */
  readonly waits: number;
  /** They accept work here. */
  readonly lead: boolean;
}

/** `null`: no date lies ahead, and there is nothing to draw. */
export function datesOf(project: string, board: Board, today: string, waits: number, lead: boolean): ProjectDates | null {
  const going = board.timeline?.cancelled ? [] : inOrder((board.timeline?.milestones ?? []).filter(goesOn));
  if (going.length === 0) return null;
  const [parts, forecasts] = [partsOf(board), forecastsOf(board, today)];
  return {
    project,
    dates: going.map((m) => ({ id: m.id, title: m.title, due: m.due, standing: standingOf(m, parts.get(m.id)), open: parts.get(m.id)?.open.length ?? 0, forecast: forecasts.get(m.id) ?? null })),
    waits,
    lead,
  };
}
