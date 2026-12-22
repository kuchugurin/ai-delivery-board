// CtbServicePanelAccordion - CANDIDATE content primitive for the right service panel.
//
// A canonical VERTICAL accordion that structures panel content into collapsible sections
// (e.g. how-to / methodology / selected item / diagnostics / trace / downstream / constraints).
// Multi-open: every section seeds its own default-open state and re-seeds when `resetKey` changes
// (e.g. when the selected item changes). Presentation-only - no business content, no inputs, no
// record editor. Consumers structure their panel content with this so no route invents its
// own panel disclosure layout. Accessible: each header is a real <button aria-expanded aria-controls>
// inside a heading; each body is a labelled region toggled with the `hidden` attribute.

import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import styles from './CtbServicePanelAccordion.module.css';

export interface CtbServicePanelAccordionItem {
  /** Stable id (also used in data-accordion-item and the aria wiring). */
  readonly id: string;
  /** Section title (rendered inside an h3 disclosure button). */
  readonly title: string;
  /** Optional compact hint shown after the title (e.g. a count). */
  readonly hint?: ReactNode;
  /** Whether the section is open when open-state (re)seeds. */
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}

export interface CtbServicePanelAccordionProps {
  readonly items: readonly CtbServicePanelAccordionItem[];
  /** When this value changes, open-state re-seeds from each item's defaultOpen (e.g. selected id). */
  readonly resetKey?: string | number;
  readonly className?: string;
}

const seedOpen = (items: readonly CtbServicePanelAccordionItem[]): Set<string> =>
  new Set(items.filter((i) => i.defaultOpen).map((i) => i.id));

export function CtbServicePanelAccordion({ items, resetKey, className }: CtbServicePanelAccordionProps) {
  const baseId = useId();
  const [openIds, setOpenIds] = useState<Set<string>>(() => seedOpen(items));
  // Re-seed from defaultOpen when the reset key changes - the React-recommended "adjust state during
  // render" pattern (no effect): e.g. selecting a different worksheet item re-opens the right sections.
  const [prevKey, setPrevKey] = useState(resetKey);
  if (resetKey !== prevKey) {
    setPrevKey(resetKey);
    setOpenIds(seedOpen(items));
  }

  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={[styles.accordion, className].filter(Boolean).join(' ')} data-ctb="service-panel-accordion">
      {items.map((item) => {
        const open = openIds.has(item.id);
        const headerId = `${baseId}-${item.id}-h`;
        const panelId = `${baseId}-${item.id}-p`;
        return (
          <section key={item.id} className={styles.item} data-accordion-item={item.id} data-open={open ? '' : undefined}>
            <h3 className={styles.headingWrap}>
              <button
                type="button"
                id={headerId}
                className={styles.header}
                aria-expanded={open}
                aria-controls={panelId}
                data-accordion-header=""
                onClick={() => toggle(item.id)}
              >
                <span className={styles.caret} aria-hidden="true" />
                <span className={styles.title}>{item.title}</span>
                {item.hint != null && <span className={styles.hint}>{item.hint}</span>}
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={headerId}
              className={styles.panel}
              data-accordion-panel=""
              hidden={!open}
            >
              {item.children}
            </div>
          </section>
        );
      })}
    </div>
  );
}
