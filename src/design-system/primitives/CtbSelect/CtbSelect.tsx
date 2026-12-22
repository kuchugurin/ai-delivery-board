// CtbSelect — CANDIDATE primitive. React Aria boundary.
// A field-styled trigger that opens a listbox popover BELOW the trigger,
// edge-aligned to its start. Resting state carries no decorative colour.

import {
  Select as AriaSelect,
  Label,
  Button,
  SelectValue,
  Popover,
  ListBox,
  ListBoxItem,
  Text,
} from 'react-aria-components';
import type { Key } from 'react-aria-components';
import type { ReactNode } from 'react';
import { t } from '../../../i18n';
import { CtbIcon } from '../../primitives/CtbIcon';
import type { CtbIconName } from '../../primitives/CtbIcon';
import { CtbTooltip } from '../../primitives/CtbTooltip';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbSelect.module.css';

export interface CtbSelectItem {
  id: string;
  label: string;
  isDisabled?: boolean;
  /** A short word for the `icon` variant — the full option name does not fit there. */
  short?: string;
  /** A quiet explanation in the same list row — a word or two, not a paragraph. */
  hint?: string;
  /** A line after the option: separates the default option from the others. */
  dividerAfter?: boolean;
}

export interface CtbSelectProps {
  label: string;
  /**
   * Keep the label as the field's accessible name but stop painting it. For a control edited INSIDE a table
   * cell the COLUMN HEADER is the visible label, so repeating it above the input is noise that also multiplies
   * the row height. Never a placeholder substitute — `label` stays required and no placeholder is implied.
   */
  labelHidden?: boolean;
  /** Optional `(i)` explanation affordance rendered beside the label (e.g. a CtbFieldInfo). */
  info?: ReactNode;
  description?: string;
  errorMessage?: string;
  placeholder?: string;
  items: CtbSelectItem[];
  selectedKey?: string | null;
  defaultSelectedKey?: string;
  onSelectionChange?: (key: string) => void;
  isDisabled?: boolean;
  isInvalid?: boolean;
  /**
   * What kind of control it looks like. `field` (default) — a FORM FIELD: label above, full-width box, field height.
   * `toolbar` — for a FLOATING CANVAS BAR: the same list, but with the height and language of the icon button next to
   * it. A form field placed in an icon bar gives a frame inside a frame, is a third taller than its neighbours and
   * reads as an empty input although it shows the SELECTED value. The label is hidden by `labelHidden`, and the
   * accessible name remains.
   */
  variant?: 'field' | 'toolbar' | 'icon';
  /**
   * `icon` — an ICON CHOICE in a column header or a bar: a glyph, next to it a SHORT word of the selected option
   * (`short`) and a quiet fill meaning "not the default". While the default is selected the word is not drawn
   * (`valueHidden`) and the icon looks like its neighbours. The variant is controlled: the word is taken from
   * `selectedKey`.
   */
  icon?: CtbIconName;
  valueHidden?: boolean;
  className?: string;
}

export function CtbSelect({
  label,
  labelHidden,
  info,
  description,
  errorMessage,
  // The default follows the page language, like every other default string in this layer: a DEFAULT surfaces in every
  // call site that does not override it.
  placeholder = t('Select a value', 'Выберите значение'),
  items,
  selectedKey,
  defaultSelectedKey,
  onSelectionChange,
  isDisabled,
  isInvalid,
  variant = 'field',
  icon = 'sort',
  valueHidden = false,
  className,
}: CtbSelectProps) {
  // Keep the listbox overlay inside document.fullscreenElement when the shell is in browser fullscreen
  // (undefined otherwise → React Aria default portal). Shared across all overlay primitives.
  const portalContainer = useFullscreenPortalContainer();
  const control = (
    <AriaSelect
      selectedKey={selectedKey}
      defaultSelectedKey={defaultSelectedKey}
      onSelectionChange={(key: Key | null) => {
        if (key != null && onSelectionChange) onSelectionChange(String(key));
      }}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      placeholder={placeholder}
      data-ctb="select"
      data-variant={variant}
      className={[styles.select, className].filter(Boolean).join(' ')}
    >
      <Label className={labelHidden || variant === 'icon' ? styles.srOnlyLabel : styles.label}>{label}</Label>
      {variant === 'icon' ? (
        // The icon's label is the field name: a tooltip for the eye, a label for a screen reader.
        <CtbTooltip content={label}>
          <Button className={styles.trigger} data-value-shown={valueHidden ? undefined : ''}>
            <CtbIcon name={icon} size="md" />
            {valueHidden ? null : (
              <SelectValue className={styles.value}>
                {({ selectedItems }) => {
                  const item = selectedItems[0] as CtbSelectItem | null | undefined;
                  return item ? (item.short ?? item.label) : null;
                }}
              </SelectValue>
            )}
          </Button>
        </CtbTooltip>
      ) : (
        <Button className={styles.trigger}>
          {/* The field shows only the NAME of the selected option. The option's `hint` is needed in the list, where
              the choice is made; in the closed field it is noise next to the value. */}
          <SelectValue className={styles.value}>
            {({ selectedItems, isPlaceholder, defaultChildren }) => {
              const item = selectedItems[0] as CtbSelectItem | null | undefined;
              return isPlaceholder || !item ? defaultChildren : item.label;
            }}
          </SelectValue>
          <CtbIcon name="chevron-down" size="sm" className={styles.chevron} />
        </Button>
      )}
      {description ? (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      ) : null}
      {errorMessage ? (
        <Text slot="errorMessage" className={styles.error}>
          {errorMessage}
        </Text>
      ) : null}
      {/* data-ctb marks the PORTALED root as repository-owned: the shared platform scrollbar
          (layers.css) scopes to owned markers only, never to React Aria implementation attributes. */}
      <Popover
        placement={variant === 'icon' ? 'bottom end' : 'bottom start'}
        offset={6}
        data-ctb="popover"
        className={styles.popover}
        UNSTABLE_portalContainer={portalContainer}
      >
        <ListBox className={styles.listbox} items={items}>
          {(item: CtbSelectItem) => (
            <ListBoxItem
              id={item.id}
              textValue={item.label}
              isDisabled={item.isDisabled}
              className={styles.option}
              data-divider-after={item.dividerAfter ? '' : undefined}
            >
              {item.label}
              {item.hint ? <span className={styles.optionHint}>{item.hint}</span> : null}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
  return withFieldInfo(control, info, labelHidden);
}
