// CtbServicePanel — CANDIDATE pattern. The single right-hand surface of the platform: the card of the selected record,
// its context and its editor.
// It is a FLOATING WINDOW (`CtbFloatingWindow`), not a docked column: a docked panel shares the width with the working
// surface, so opening a card squeezes the register behind it.
// The panel is PRESENTATIONAL AND CONTROLLED FROM OUTSIDE: the shell holds the open state, position and size. It is
// NEVER a dialog: focus is not trapped, the background is not dimmed, work under it goes on.
// The frame, header and handles belong to the window. What stays here is the NAME of the surface:
// `data-ctb="service-panel"` and its markup vocabulary (`service-panel-header`, `service-panel-body`), by which
// consumers and tests find the panel.

import type { ReactNode } from 'react';
import { t } from '../../../i18n';
import { CtbFloatingWindow } from '../CtbFloatingWindow';
import type { CtbWindowGeometry } from '../CtbFloatingWindow';

export interface CtbServicePanelProps {
  /** Stable id of the panel region (an external toggle points aria-controls here). */
  id?: string;
  /** Accessible region name; falls back to the title. */
  ariaLabel?: string;
  /** Visible panel title (also the accessible name when ariaLabel is omitted). */
  title: string;
  /** Optional short neutral context line under the title. */
  contextLine?: string;
  /** Window position and size — held and remembered by the shell. */
  geometry: CtbWindowGeometry;
  minWidth: number;
  maxWidth: number;
  minHeight?: number;
  maxHeight?: number;
  onGeometryChange: (geometry: CtbWindowGeometry) => void;
  /** The cross in the header: close the panel. */
  onClose: () => void;
  closeLabel?: string;
  /** Extra header buttons, placed before the cross. */
  headActions?: ReactNode;
  /** Panel body content (internally scrolling). */
  children: ReactNode;
  /** Optional footer (only when the panel contract genuinely requires one). */
  footer?: ReactNode;
  className?: string;
}

export function CtbServicePanel({
  id,
  ariaLabel,
  title,
  contextLine,
  geometry,
  minWidth,
  maxWidth,
  minHeight,
  maxHeight,
  onGeometryChange,
  onClose,
  closeLabel = t('Close panel', 'Закрыть панель'),
  headActions,
  children,
  footer,
  className,
}: CtbServicePanelProps) {
  return (
    <CtbFloatingWindow
      id={id}
      ariaLabel={ariaLabel}
      title={title}
      contextLine={contextLine}
      geometry={geometry}
      minWidth={minWidth}
      maxWidth={maxWidth}
      minHeight={minHeight}
      maxHeight={maxHeight}
      onGeometryChange={onGeometryChange}
      onClose={onClose}
      closeLabel={closeLabel}
      moveLabel={t('Move panel', 'Переместить панель')}
      resizeLabel={t('Resize panel', 'Изменить размер панели')}
      headActions={headActions}
      dataCtb="service-panel"
      headDataCtb="service-panel-header"
      bodyDataCtb="service-panel-body"
      footer={footer}
      className={className}
    >
      {children}
    </CtbFloatingWindow>
  );
}
