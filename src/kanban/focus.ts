// Where the keyboard goes when what was pressed is gone. After a write a row is drawn in another place, or folded away, or not there at all, and the
// focus falls on the body of the page: a person without a mouse would start again from the top.

/** For so many frames the page is watched: a menu closes and the rows are drawn anew in their own time. */
const WATCHED = 40;
/** A window that closes gives the focus back by itself, a frame or two later, and that place is the better one. */
const PATIENCE = 4;

/** The open tab of the workspace: there is always one. */
export const OPEN_TAB = '[data-ctb-tabs-head] [role="tab"][aria-selected="true"]';
export const cardMenuOf = (card: string): string => `[data-kanban-card-menu="${CSS.escape(card)}"]`;
/** The menu of a milestone on the timeline; without one, that of the whole plan. */
export const milestoneMenuOf = (milestone: string | null | undefined): string => `[data-timeline-menu="${CSS.escape(milestone ?? '')}"]`;

/** What lies under a page or a dialog is on the page too, with the same buttons, and the keyboard cannot use it there. */
const within = (place: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>(place)].find((el) => el.closest('[inert], [aria-hidden="true"]') === null);

/** `places`: selectors, the best one first. The focus goes to the first of them that is on the page, and only if it has fallen. */
export function keepFocus(...places: readonly string[]): void {
  let [left, fallen] = [WATCHED, 0];
  const look = () => {
    fallen = document.activeElement === null || document.activeElement === document.body ? fallen + 1 : 0;
    if (fallen >= PATIENCE) places.map(within).find((el) => el !== undefined)?.focus();
    left -= 1;
    if (left > 0) window.requestAnimationFrame(look);
  };
  window.requestAnimationFrame(look);
}
