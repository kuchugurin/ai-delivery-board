// CtbPanelToggle - CANDIDATE pattern. The single canonical expand/collapse control
// for the shell's docked panels.
//
// Built on CtbIconButton so target size, radius, hover, focus-visible and disabled
// behaviour are byte-identical to every other compact icon action. It renders the
// canonical DOCKED-PANEL glyph - a rectangle with a divided section: `panel-left` for
// the left navigation, the mirrored `panel-right` for the right contextual panel -
// NEVER a chevron or an arrow. The open/collapsed state is conveyed by aria-expanded,
// the state-specific accessible name + tooltip, and a restrained active surface (not
// colour-only). There is no second toggle implementation: the global RIGHT panel reuses
// THIS component with `side="right"`.

import { CtbIconButton } from '../../primitives/CtbIconButton';
import type { CtbIconName } from '../../primitives/CtbIcon';
import styles from './CtbPanelToggle.module.css';

export type CtbPanelSide = 'left' | 'right';

export interface CtbPanelToggleProps {
  /** Which docked panel this toggle controls. Selects the mirrored panel glyph. */
  side: CtbPanelSide;
  /** Current panel state. */
  isExpanded: boolean;
  /** Invoked when the user activates the toggle. */
  onToggle: () => void;
  /** Accessible name + tooltip while expanded (the action is "collapse"). */
  labelExpanded: string;
  /** Accessible name + tooltip while collapsed (the action is "expand"). */
  labelCollapsed: string;
  /** id of the region this toggle shows/hides (sets aria-controls). */
  controlsId?: string;
  isDisabled?: boolean;
  className?: string;
}

/** The canonical docked-panel glyph, mirrored by side. Never a chevron/arrow. */
function panelIconFor(side: CtbPanelSide): CtbIconName {
  return side === 'left' ? 'panel-left' : 'panel-right';
}

export function CtbPanelToggle({
  side,
  isExpanded,
  onToggle,
  labelExpanded,
  labelCollapsed,
  controlsId,
  isDisabled,
  className,
}: CtbPanelToggleProps) {
  const label = isExpanded ? labelExpanded : labelCollapsed;
  return (
    <CtbIconButton
      icon={panelIconFor(side)}
      label={label}
      onPress={onToggle}
      isDisabled={isDisabled}
      aria-expanded={isExpanded}
      aria-controls={controlsId}
      data-panel-open={isExpanded ? '' : undefined}
      className={[isExpanded ? styles.open : '', className].filter(Boolean).join(' ')}
    />
  );
}
