// CtbTabs - CANDIDATE primitive. React Aria boundary.
// Visual rules: NO underline, NO decorative line under the tab row, NO uppercase, NO pill. The active tab is signalled
// by stronger text colour + weight and a subtle selected surface, and is visually attached to the panel surface below.
// Inactive tabs use secondary text colour.

import type { ReactNode, Key } from 'react';
import {
  Tabs as AriaTabs,
  TabList as AriaTabList,
  Tab as AriaTab,
  TabPanel as AriaTabPanel,
} from 'react-aria-components';
import styles from './CtbTabs.module.css';

export interface CtbTabItem {
  id: string;
  label: string;
  isDisabled?: boolean;
}

export interface CtbTabsProps {
  tabs: CtbTabItem[];
  panels: Record<string, ReactNode>;
  selectedKey?: string;
  defaultSelectedKey?: string;
  onSelectionChange?: (id: string) => void;
  ariaLabel?: string;
  /** Tools at the far end of the tab row. They stay in their place whichever tab is open. */
  end?: ReactNode;
  className?: string;
}

export function CtbTabs({
  tabs,
  panels,
  selectedKey,
  defaultSelectedKey,
  onSelectionChange,
  ariaLabel,
  end,
  className,
}: CtbTabsProps) {
  return (
    <AriaTabs
      selectedKey={selectedKey}
      defaultSelectedKey={defaultSelectedKey}
      onSelectionChange={(key: Key) => onSelectionChange?.(String(key))}
      data-ctb="tabs"
      className={[styles.tabs, className].filter(Boolean).join(' ')}
    >
      <div className={styles.head} data-ctb-tabs-head="">
        <AriaTabList aria-label={ariaLabel} className={styles.tablist} items={tabs}>
          {(tab: CtbTabItem) => (
            <AriaTab id={tab.id} isDisabled={tab.isDisabled} className={styles.tab}>
              {tab.label}
            </AriaTab>
          )}
        </AriaTabList>
        {end ? <div className={styles.end}>{end}</div> : null}
      </div>
      {tabs.map((tab) => (
        <AriaTabPanel key={tab.id} id={tab.id} className={styles.panel}>
          {panels[tab.id]}
        </AriaTabPanel>
      ))}
    </AriaTabs>
  );
}
