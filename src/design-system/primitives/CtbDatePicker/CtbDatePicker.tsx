// CtbDatePicker - CANDIDATE primitive. React Aria boundary.
// A visible date field: editable date segments shown inline inside a
// field-styled group, with a calendar trigger that opens a calendar popover
// BELOW the field, edge-aligned to its start. Locale-agnostic - RAC reads the
// active locale from context (e.g. an <I18nProvider>), never hardcoded here.

import {
  DatePicker as AriaDatePicker,
  Label,
  Group,
  DateInput,
  DateSegment,
  Button,
  Popover,
  Dialog,
  Calendar,
  CalendarGrid,
  CalendarGridHeader,
  CalendarHeaderCell,
  CalendarGridBody,
  CalendarCell,
  Heading,
  Text,
  FieldError,
} from 'react-aria-components';
import type { DateValue } from 'react-aria-components';
import type { CalendarDate } from '@internationalized/date';
import { t } from '../../../i18n';
import { CtbIcon } from '../../primitives/CtbIcon';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import type { ReactNode } from 'react';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import styles from './CtbDatePicker.module.css';

export interface CtbDatePickerProps {
  label: string;
  /**
   * Keep the label as the field's accessible name but stop painting it. For a control edited INSIDE a table
   * cell the COLUMN HEADER is the visible label, so repeating it above the input is noise that also multiplies
   * the row height. Never a placeholder substitute - `label` stays required and no placeholder is implied.
   */
  labelHidden?: boolean;
  /**
   * CALENDAR ICON ONLY, INSTEAD OF EDITABLE SEGMENTS.
   * In a FORM the segments are the best option: a date is typed without opening the calendar. In a register CELL they
   * turn into a format hint half a column wide that repeats in every row and pushes out the value itself.
   * The value is NOT LOST: it is printed as text next to the icon (nothing when empty) and edited with the calendar.
   * The keyboard still works: the calendar button takes focus and opens the calendar.
   */
  segmentsHidden?: boolean;
  /** Optional `(i)` explanation affordance rendered beside the label (e.g. a CtbFieldInfo). */
  info?: ReactNode;
  value?: CalendarDate | null;
  defaultValue?: CalendarDate;
  onChange?: (v: CalendarDate | null) => void;
  description?: string;
  errorMessage?: string;
  isDisabled?: boolean;
  isInvalid?: boolean;
  className?: string;
}

export function CtbDatePicker({
  label,
  labelHidden,
  segmentsHidden,
  info,
  value,
  defaultValue,
  onChange,
  description,
  errorMessage,
  isDisabled,
  isInvalid,
  className,
}: CtbDatePickerProps) {
  // Keep the calendar overlay inside document.fullscreenElement in browser fullscreen (shared overlay utility).
  const portalContainer = useFullscreenPortalContainer();
  const control = (
    <AriaDatePicker
      data-ctb="date-picker"
      className={[styles.datePicker, className].filter(Boolean).join(' ')}
      value={value}
      defaultValue={defaultValue}
      onChange={(v: DateValue | null) => {
        if (onChange) onChange((v as CalendarDate | null) ?? null);
      }}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
    >
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      <Group className={styles.group} data-segments={segmentsHidden ? 'hidden' : undefined}>
        {segmentsHidden ? (
          /* The value is text, the edit is the calendar. An empty date draws nothing: a format hint in a cell takes
             the place of the value and says nothing about it. */
          <span className={styles.valueText} data-ctb="date-picker-value">
            {value ? value.toString() : ''}
          </span>
        ) : (
          <DateInput className={styles.input}>
            {(segment) => (
              <DateSegment segment={segment} className={styles.segment} />
            )}
          </DateInput>
        )}
        <Button className={styles.trigger} aria-label={t('Open calendar', 'Открыть календарь')}>
          <CtbIcon name="calendar" size="sm" className={styles.triggerIcon} />
        </Button>
      </Group>
      {description ? (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      ) : null}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
      {/* data-ctb marks the PORTALED root as repository-owned: the shared platform scrollbar
          (layers.css) scopes to owned markers only, never to React Aria implementation attributes. */}
      <Popover
        placement="bottom start"
        offset={6}
        data-ctb="popover"
        className={styles.popover}
        UNSTABLE_portalContainer={portalContainer}
      >
        <Dialog className={styles.dialog}>
          <Calendar className={styles.calendar}>
            <header className={styles.calendarHeader}>
              <Button slot="previous" className={styles.navButton}>
                <CtbIcon name="chevron-left" size="sm" />
              </Button>
              <Heading className={styles.heading} />
              <Button slot="next" className={styles.navButton}>
                <CtbIcon name="chevron-right" size="sm" />
              </Button>
            </header>
            <CalendarGrid className={styles.grid}>
              <CalendarGridHeader>
                {(day) => (
                  <CalendarHeaderCell className={styles.headerCell}>
                    {day}
                  </CalendarHeaderCell>
                )}
              </CalendarGridHeader>
              <CalendarGridBody>
                {(date) => (
                  <CalendarCell date={date} className={styles.cell} />
                )}
              </CalendarGridBody>
            </CalendarGrid>
          </Calendar>
        </Dialog>
      </Popover>
    </AriaDatePicker>
  );
  return withFieldInfo(control, info, labelHidden);
}
