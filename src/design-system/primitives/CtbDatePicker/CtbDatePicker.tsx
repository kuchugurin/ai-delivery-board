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
import { useEffect, useRef } from 'react';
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

/** What people type between the parts of a date. */
const BETWEEN = /^[./,\-\s]$/;

/**
 * "5.1.2027": after a part that is not full a separator goes on to the next one. React Aria passes separators over, and would take the 1 of January together with
 * the 2 of the year, as December. After a full part the focus has gone on by itself, and the separator says nothing new.
 */
function useSeparators() {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = group.current;
    if (!el) return;
    /** The part the last digit went into. */
    let typed: EventTarget | null = null;
    const goOn = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      if (typed === null || typed !== e.target) return;
      typed = null;
      const parts = [...el.querySelectorAll<HTMLElement>('[data-type]:not([data-type="literal"])')];
      parts[parts.indexOf(e.target as HTMLElement) + 1]?.focus();
    };
    // The text and not the key: the keyboard of a phone does not say which one it was.
    const onInput = (e: InputEvent) => {
      const text = e.data ?? '';
      if (BETWEEN.test(text)) goOn(e);
      else typed = /\d/.test(text) ? e.target : null;
    };
    // But the space bar never comes as text: the group takes it for a press.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' && (e.target as HTMLElement).dataset.type !== undefined) goOn(e);
    };
    el.addEventListener('beforeinput', onInput, true);
    el.addEventListener('keydown', onKey, true);
    return () => {
      el.removeEventListener('beforeinput', onInput, true);
      el.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return group;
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
  const group = useSeparators();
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
      <Group ref={group} className={styles.group} data-segments={segmentsHidden ? 'hidden' : undefined}>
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
