// Who owns a cell — the CELL CURSOR or a control inside the cell.
// WHY A CONSUMER CANNOT DECIDE THIS. Range selection listens NATIVELY on the table root, while React attaches its
// handlers to the application root, i.e. HIGHER in the tree. A `stopPropagation` in a cell handler arrives when the
// table has already taken the event: it cannot be stopped from inside the cell. So the rule lives here, at the source
// of the event.
// THE RULE: A CELL THAT IS PRESSED IS NOT A CELL THAT IS OUTLINED. A list, a search field or an edit button in a row
// are places of action, not values: a selection frame on them and a sum under them answer a question nobody asked.
// THE WHOLE CELL, NOT THE POINT HIT. Checking whether the click hit the control itself is not enough: a cell has its
// own padding, and a miss at the edge of the control would draw the frame again, so the rule would work only
// sometimes.
// THE SEARCH STAYS INSIDE THE CELL. Ancestors do not count: a register row may be pressable itself, and an unbounded
// search upwards would call every cell of the table a control.

/**
 * Elements people come to a cell for. Roles are listed next to tags because `CtbSelect` and `CtbObjectPicker` render
 * native `button` and `input`, while `react-aria-components` puts roles on them, and future controls not built from
 * form tags are recognised by role too.
 */
const CONTROL_SELECTOR = [
  'input',
  'select',
  'textarea',
  'button',
  'a[href]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="combobox"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="textbox"]',
  '[role="spinbutton"]',
].join(', ');

/**
 * Whether the cell holds a control. The cell itself does not count as one — otherwise a pressable row would take the
 * whole table with it.
 */
export function ctbCellHoldsControl(cell: Element): boolean {
  const control = cell.querySelector(CONTROL_SELECTOR);
  return control !== null && control !== cell;
}
