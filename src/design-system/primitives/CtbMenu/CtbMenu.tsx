// CtbMenu - CANDIDATE primitive. React Aria boundary.
// ONE MENU FOR MANY RECORDS. The menu is not wrapped around its button: the surface holds a single one and says which
// element it hangs on. A board of three hundred cards then has three hundred plain buttons and not three hundred closed
// menus, and the events of an open menu do not travel through the card under it.

import { useRef } from 'react';
import { Header, Menu, MenuItem, MenuSection, Popover, Separator, SubmenuTrigger, Text } from 'react-aria-components';
import type { Key } from 'react-aria-components';
import { CtbIcon } from '../CtbIcon';
import type { CtbIconName } from '../CtbIcon';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbMenu.module.css';

export interface CtbMenuItem {
  id: string;
  label: string;
  icon?: CtbIconName;
  /** A second line: why the item is closed, or what will happen. */
  hint?: string;
  isDisabled?: boolean;
  /** The item is a link and opens in a new tab. */
  href?: string;
  /** Draw a line above the item. */
  separated?: boolean;
  /** A submenu. Its items report the same `onAction`. */
  items?: readonly CtbMenuItem[];
  /** The heading of the submenu. */
  heading?: string;
}

export interface CtbMenuProps {
  label: string;
  items: readonly CtbMenuItem[];
  /** The element the menu hangs on. `null`: closed. */
  anchor: Element | null;
  onAction: (id: string) => void;
  onClose: () => void;
}

/**
 * Opened from the keyboard, the menu itself takes the focus and its first item only looks chosen, so Enter would do nothing:
 * the plain button under the menu is unknown to React Aria. The focus goes on to the first item that can be used.
 */
const focusFirstItem = (menu: HTMLElement | null) =>
  menu?.addEventListener('focus', () => menu.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus());

export function CtbMenu({ label, items, anchor, onAction, onClose }: CtbMenuProps) {
  const portalContainer = useFullscreenPortalContainer();
  const anchorRef = useRef<Element | null>(null);
  anchorRef.current = anchor;

  const act = (key: Key) => {
    onClose();
    onAction(String(key));
  };
  const face = (item: CtbMenuItem) => (
    <>
      {item.icon ? <CtbIcon name={item.icon} size="sm" /> : <span className={styles.noIcon} />}
      <span className={styles.words}>
        <Text slot="label">{item.label}</Text>
        {item.hint ? (
          <Text slot="description" className={styles.hint}>
            {item.hint}
          </Text>
        ) : null}
      </span>
      {item.items ? <CtbIcon name="chevron-right" size="sm" /> : null}
    </>
  );
  const row = (item: CtbMenuItem) => (
    <MenuItem key={item.id} id={item.id} textValue={item.label} isDisabled={item.isDisabled} className={styles.item} {...(item.href ? { href: item.href, target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {face(item)}
    </MenuItem>
  );

  return (
    <Popover
      triggerRef={anchorRef}
      isOpen={anchor !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      placement="bottom end"
      offset={4}
      data-ctb="menu"
      className={styles.popover}
      UNSTABLE_portalContainer={portalContainer}
    >
      <Menu ref={focusFirstItem} aria-label={label} className={styles.menu} onAction={act} onClose={onClose} autoFocus="first">
        {items.flatMap((item) => [
          item.separated ? <Separator key={`${item.id}:line`} className={styles.separator} /> : null,
          item.items ? (
            <SubmenuTrigger key={item.id}>
              {row(item)}
              <Popover className={styles.popover} data-ctb="menu" offset={-2} UNSTABLE_portalContainer={portalContainer}>
                <Menu aria-label={item.heading ?? item.label} className={styles.menu} onAction={act}>
                  <MenuSection>
                    {item.heading ? <Header className={styles.heading}>{item.heading}</Header> : null}
                    {item.items.map(row)}
                  </MenuSection>
                </Menu>
              </Popover>
            </SubmenuTrigger>
          ) : (
            row(item)
          ),
        ])}
      </Menu>
    </Popover>
  );
}
