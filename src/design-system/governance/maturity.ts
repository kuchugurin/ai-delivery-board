// Design system component maturity governance (metadata, not runtime logic).
//
// Every component is `candidate`. Promotion to `stable` requires a maintainer
// review. Each entry records intended/prohibited use and the review requirement.

export type Maturity = 'planned' | 'candidate' | 'stable' | 'deprecated';
export type DesignSystemLayer = 'primitive' | 'composite' | 'pattern';

export interface ComponentMaturity {
  readonly name: string;
  readonly layer: DesignSystemLayer;
  readonly maturity: Maturity;
  readonly intendedUse: string;
  readonly prohibitedUse: string;
  readonly ownerAcceptance: string;
  /** Replacement target when deprecated. */
  readonly replacement?: string;
  readonly note?: string;
}

const CANDIDATE = 'Maintainer review required before promotion to stable.';

function candidate(
  name: string,
  layer: DesignSystemLayer,
  intendedUse: string,
  prohibitedUse: string,
): ComponentMaturity {
  return { name, layer, maturity: 'candidate', intendedUse, prohibitedUse, ownerAcceptance: CANDIDATE };
}

export const COMPONENT_MATURITY: readonly ComponentMaturity[] = [
  // Primitives
  candidate('CtbButton', 'primitive', 'Primary/secondary/quiet/destructive text actions.', 'Do not use as a compact icon-only action (use CtbIconButton).'),
  candidate('CtbIcon', 'primitive', 'Canonical icon rendering from the bounded allowlist.', 'Do not import lucide-react elsewhere; do not add custom SVG copies.'),
  candidate('CtbIconButton', 'primitive', 'Canonical 28x28 compact icon action with required label + tooltip.', 'No green resting create/save, no red resting delete.'),
  candidate('CtbTextField', 'primitive', 'Single-line labelled text input.', 'Do not use placeholder as a label substitute.'),
  candidate('CtbTextArea', 'primitive', 'Multi-line labelled input with explicit resize policy.', 'Do not use as the record-editor (out of scope).'),
  candidate('CtbSelect', 'primitive', 'Accessible custom select; popover opens below, edge-aligned.', 'Do not use a native <select> as the final control.'),
  candidate('CtbObjectPicker', 'primitive', 'Searchable record picker; bounded portaled popover; name primary, id as muted trace.', 'Do not show a raw id as the primary option label; not for tiny enum lists (use CtbSelect).'),
  candidate('CtbDatePicker', 'primitive', 'Visible date field + calendar popover (locale-aware).', 'Do not hide the editor behind a plain text field.'),
  candidate('CtbCheckbox', 'primitive', 'Boolean/indeterminate selection with a visible mark.', 'Do not signal state with colour alone.'),
  candidate('CtbRadioGroup', 'primitive', 'Single choice among a small mutually-exclusive set.', 'Do not use for many options (use CtbSelect).'),
  candidate('CtbSwitch', 'primitive', 'Immediate on/off toggle.', 'Do not use as the default for every boolean (prefer CtbCheckbox in forms).'),
  candidate('CtbBadge', 'primitive', 'Restrained status label (neutral default).', 'Do not use as decorative colour for ordinary metadata.'),
  candidate('CtbTooltip', 'primitive', 'Supplementary hint on hover and focus.', 'Do not place essential information only in a tooltip.'),
  candidate('CtbPopover', 'primitive', 'Non-modal contextual overlay.', 'Do not use for modal flows (use CtbDialog).'),
  candidate('CtbMenu', 'primitive', 'Actions of one record: a single menu per surface, hung on the button or card it was asked from. Closed items say why.', 'Do not wrap one around every row; not for choosing a value (use CtbSelect).'),
  candidate('CtbDialog', 'primitive', 'Modal dialog / destructive confirmation. Two widths via `size`: `default` for a question or a single field, `wide` for content that is READ as a table (e.g. an import preview).', 'Do not implement a record editor as a dialog. Do not add drag-to-move or resize handles: a modal is centred by contract, and its position is not user state.'),
  candidate('CtbFieldHelp', 'primitive', 'Quiet field-note affordance: a light popover anchored near the field label. Default is the "(i)" explanation; `icon` + `purpose` allow another anchored note of the same shape (e.g. a data-quality warning) so a surface never invents a second overlay.', 'Do not center it as a modal; do not place essential data only here - the trigger glyph and its accessible name must carry the fact; default tooltip is "Explanation".'),
  candidate('CtbFieldInfo', 'primitive', 'The (i) explanation affordance beside a field label: a focusable icon trigger over CtbTooltip, carrying a two-part "what it means / what it gives the decision" note.', 'Do not place essential data only here; do not invent a product-specific tooltip; not a resting coloured control.'),
  candidate('CtbBreadcrumbs', 'primitive', 'Compact navigation trail (generic candidate).', 'Do not assemble into the production shell yet.'),
  candidate('CtbTabs', 'primitive', 'Tabbed section switching (generic candidate).', 'No underline/decorative line/uppercase/pill; not the production chrome.'),
  candidate('CtbTable', 'primitive', 'Dense, scannable generic register table. Optional row windowing (`windowRows`): with `bodyScroll`, rows are drawn a page at a time and extended on scroll - ONE continuous list, no page controls. Optional cell-range selection (`cellSelection`): drag / Shift+click / Shift+arrows outline a rectangle of cells, reported back as row and column ids. Optional frozen leading columns (`frozenColumns`): the first N columns stay put under horizontal scrolling. Optional widths by hand (`onColumnWidthsChange`): an edge is a border between two neighbours, so the table always fits its place.', 'No business adapters, editing, pagination, or zebra/grid framing. Row windowing is not pagination: it adds no visible paging and never breaks the list. Cell selection is opt-in, never replaces row selection, and holds no state in React - it paints the DOM, because a re-render of a large register costs seconds. In `bodyScroll` there is exactly ONE scroll port (the wrapper, both axes) with a sticky header: a second one on the body would make frozen columns impossible, since a cell would then stick to an ancestor that never scrolls sideways. Freezing needs declared column widths and stops at the first column without one - it never guesses an offset.'),
  candidate('CtbGrid', 'primitive', 'Dense virtualised spreadsheet grid (rows AND columns), fixed row height, sticky header, columns frozen BY NAME, cell-range selection. The header is where columns are controlled: hide any column (a seam marks and restores it), collapse a whole column group from an Excel-style outline band, drag the header edge to resize. Row blocks get the SAME language turned on its side: a gutter left of the first column draws the nesting bracket over exactly the rows that disappear and carries the −/+ box on the block head, which stays. Plain divs with grid/row/gridcell roles - no React Aria collection, because rebuilding one costs ~0.4 ms per cell which makes a sheet of hundreds of rows scroll jerkily.', 'NOT a second table language: CtbTable stays the REGISTER (a page of rows, rich cells, height by content), CtbGrid is the SHEET (thousands of cells, geometry known in advance). Do not use it for a paginated register, and do not give it business adapters, pagination, zebra or its own colours. It OWNS no view state: hidden columns, widths and collapsed groups belong to the consumer - the grid renders them and reports intent.'),
  candidate('CtbKeyValueList', 'primitive', 'The single canonical two-column definition list for structured, read-only facts in right panels (<dl>/<dt>/<dd> on a shared-label-column grid): assignee, status, date, counts, references and similar stable field/value facts. Subdued labels, primary values, one canonical missing placeholder, optional semantic value tone. Several lists in one panel align to a single label track when the container sets `--ctb-key-value-label-column`.', 'Do not use for narrative prose (methodology, guidance, rationale, descriptions), as an editable form, a record editor or a data grid; no inputs, no actions, no decorative fills, no zebra striping.'),
  // Composites
  candidate('CtbField', 'composite', 'Labelled-field wrapper for composing arbitrary controls.', 'Do not duplicate built-in field semantics of RAC-based primitives.'),
  candidate('CtbActionCluster', 'composite', 'Consistent grouping/alignment of actions.', 'Do not introduce route-local action spacing.'),
  candidate('CtbFormSection', 'composite', 'Grouped form fields with heading + grid.', 'Do not encode surface-specific layout.'),
  // State patterns
  candidate('CtbEmptyState', 'pattern', 'Concise empty result presentation.', 'No giant illustration, gradient, or fake metric.'),
  candidate('CtbLoadingState', 'pattern', 'Accessible loading indication (reduced-motion safe).', 'Do not use an animation-only skeleton as the sole signal.'),
  candidate('CtbErrorState', 'pattern', 'Restrained inline error presentation.', 'Do not oversize or wrap in a decorative card.'),
  // Shell patterns
  candidate(
    'CtbPanelToggle',
    'pattern',
    'The single canonical expand/collapse control for docked shell panels (left nav rail now; future right panel via side="right"). Built on CtbIconButton.',
    'Do not create a second panel-toggle implementation; do not alter target size, radius, hover, focus-visible or disabled behaviour - only chevron direction may mirror by side/state.',
  ),
  candidate(
    'CtbFullscreenAction',
    'pattern',
    'The single canonical fullscreen control; used exactly once in the shell top context row, targeting the main product region via the browser Fullscreen API.',
    'Do not render in tabs, workspace local toolbars, placeholder content, the left rail, or more than once; do not target the navigation rail.',
  ),
  // Floating window of the shell
  candidate(
    'CtbFloatingWindow',
    'pattern',
    'The single floating window of the platform: a frame over the working surface, dragged by its header (mouse, or arrows on the grip), resized by its edges and corners and closed with the cross. Controlled from outside: the shell holds and remembers position and size. The shell menus and the right panel are built on it, so the working surface always keeps the full width.',
    'Not a dialog and not modal: focus is not trapped, the background is not dimmed, the content under it stays usable. Do not build a second floating window and do not use it instead of CtbDialog, a popover or a tooltip; no business calculations inside - the window is only a frame.',
  ),
  // Right service panel
  candidate(
    'CtbServicePanel',
    'pattern',
    'The single right-hand surface of the platform: the card of the selected record, its context and its editor. A FLOATING WINDOW over the working surface (`CtbFloatingWindow`): dragged by its header, resized by its edges, closed with the cross. The panel has no frame of its own, only the name of the surface and its markup vocabulary. Controlled from outside: the shell holds and remembers the open state, position and size; the width limit is 960px ∧ 50vw.',
    'Not a docked column and does not share the width with the working surface. Not a route-local card, not a replacement for a dialog or a drawer, not a workspace column and not a record editor; do not add a second close control and do not put business conclusions, methodology, diagnostics or invented statuses inside.',
  ),
  // Right service panel content model
  candidate(
    'CtbServicePanelAccordion',
    'pattern',
    'The canonical VERTICAL accordion for structuring right-service-panel content into collapsible sections (how-to / methodology / selected item / diagnostics / trace / downstream / constraints). Multi-open; each section seeds its own default-open state and re-seeds when the resetKey (e.g. selected item) changes. Accessible disclosure (button + region).',
    'Do not use as a navigation menu, a primary editor container, a route-local one-off, or to hide essential primary work; no inputs or record editor inside; do not place the central worksheet content here.',
  ),
] as const;

export const MATURITY_ORDER: readonly Maturity[] = ['planned', 'candidate', 'stable', 'deprecated'];

export function maturityOf(name: string): Maturity | undefined {
  return COMPONENT_MATURITY.find((c) => c.name === name)?.maturity;
}
