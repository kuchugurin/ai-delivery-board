// CtbObjectPicker - CANDIDATE primitive. React Aria boundary.
// A SEARCHABLE record picker built for constrained panels (e.g. a docked right-side editor): a field-styled input + a
// toggle that opens a BOUNDED listbox popover. The popover is portaled by React Aria, so it never clips inside a
// scroll container (a raw <select>/listbox spilled over the form). Each option renders a readable PRIMARY name, a
// muted SECONDARY meta line, and a muted trace id - never a raw id as the primary label. Resting state carries no
// decorative colour. Domain-agnostic: callers pass {id,label,meta,trace} options derived from their own records.
// TWO MECHANISMS, ONE CONTRACT. Browse mode (the default) is a React Aria ComboBox. Search-first mode is a React Aria
// AUTOCOMPLETE - see `SearchFirstPicker` for why they cannot be the same component. Both expose the identical props,
// `data-ctb` hooks and CSS.
// THIRD: SEARCH IN THE LIST (`searchInList`) - a Select whose open list starts with a visible search field
// (`ListSearchPicker`). Browse mode has search too, but it lives in the field itself: in a narrow table cell it is not
// visible, and a long open list reads as a list without search.

import {
  ComboBox as AriaComboBox,
  Select as AriaSelect,
  Autocomplete,
  SearchField,
  TextField,
  Label,
  Input,
  Button,
  Popover,
  ListBox,
  ListBoxItem,
  FieldError,
  Text,
} from 'react-aria-components';
import type { Key, Selection } from 'react-aria-components';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { locale, t } from '../../../i18n';
import { CtbIcon } from '../CtbIcon';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbObjectPicker.module.css';

export interface CtbObjectPickerOption {
  /** Stable record id (also the default trace value). */
  id: string;
  /** Primary, human-readable label (the record name). */
  label: string;
  /** Secondary metadata (e.g. role · category). */
  meta?: string;
  /**
   * Muted trace id shown as secondary reference. Omit → defaults to `id`; pass `''` to SUPPRESS it entirely (when the
   * raw key must never appear on screen).
   */
  trace?: string;
  isDisabled?: boolean;
}

export interface CtbObjectPickerProps {
  label: string;
  /**
   * Keep the label in the DOM and the accessibility tree but paint nothing - the same contract
   * `CtbSelect` / `CtbTextField` already carry, for a control edited INSIDE a table cell where the column
   * header is the visible label. It exists as a PROP so the hiding is declared by the consumer instead of
   * being clipped by product CSS reaching into this primitive's internals: the `(i)` slot is placed on the
   * label's line, so a label hidden behind the primitive's back drops the icon onto the control itself.
   */
  labelHidden?: boolean;
  /** Muted helper line under the field (e.g. where the values come from). */
  description?: string;
  placeholder?: string;
  options: readonly CtbObjectPickerOption[];
  /** Controlled selection. `null` = nothing selected (also used as a reset-after-add picker). */
  selectedKey?: string | null;
  onSelectionChange?: (key: string | null) => void;
  isDisabled?: boolean;
  isInvalid?: boolean;
  errorMessage?: string;
  /** Shown when the search matches nothing / the list is empty. */
  emptyText?: string;
  className?: string;
  /**
   * The canonical `(i)` field explanation (a CtbFieldInfo), placed in the shared slot BESIDE the label - the same
   * affordance CtbTextField / CtbTextArea / CtbSelect / CtbDatePicker already carry. A reference field is the hardest
   * to read correctly without it ("which registry does this point into?"), so the picker must not be the single field
   * primitive that cannot explain itself.
   */
  info?: ReactNode;

  // --- SEARCH-FIRST (opt-in; off by default so existing consumers are untouched) --------------------
  /**
   * Render NO options until the query reaches `minQueryLength`. For pickers over a large record
   * population, where opening a full catalogue and scrolling it is the wrong interaction.
   * Default `false` - the picker keeps its browse-the-list behaviour.
   */
  searchFirst?: boolean;
  /** searchFirst only. Meaningful (letters/digits) characters required before searching. Default 2. */
  minQueryLength?: number;
  /** searchFirst only. Hard cap on rendered results. Default 8. */
  maxResults?: number;
  /** searchFirst only. Helper shown while the query is still too short. */
  shortQueryText?: string;
  /** searchFirst only. Shown when more records matched than `maxResults` renders. */
  overflowText?: string;

  // --- CREATE WHAT IS MISSING (opt-in) ---
  /**
   * CREATES A TYPED NAME THAT IS NOT IN THE LIST. When omitted, only existing options can be chosen.
   * Without it a reference field is a trap: a combobox without a value of its own silently returns the previous one,
   * so the typed text disappears with no explanation.
   * Creating the RECORD is the caller's job: the primitive does not know its kind or where it belongs. It only offers
   * the action and hands over the typed name.
   */
  onCreate?: (label: string) => void;
  /** Text of the create row. Defaults to `Create: "text"` in the current language. */
  createText?: (label: string) => string;
  /**
   * SEARCH AS THE FIRST ROW OF THE OPEN LIST, not in the field itself. The field shows the selected value; a click
   * opens the list with the cursor already in the search box. The primitive cannot clear a value by itself in this
   * mode either: that is an option supplied by the caller.
   */
  searchInList?: boolean;
  /** `searchInList` only. Placeholder of the search box. Defaults to "Find…" in the current language. */
  searchPlaceholder?: string;
}

/** Key of the create row: it is in the same collection as the records and must never match a real id. */
const CREATE_KEY = '__ctb-object-picker-create__';

const defaultCreateText = (label: string): string => t(`Create: "${label}"`, `Завести: "${label}"`);

/**
 * Whether the create row is needed: there is a handler, there is a name, and the list does NOT have that name yet.
 * Compared by LABEL and case-insensitively: offering to create "alpha" next to "Alpha" would offer a second copy of
 * the same record.
 */
function createRow(
  options: readonly CtbObjectPickerOption[],
  trimmed: string,
  onCreate: ((label: string) => void) | undefined,
  createText: (label: string) => string,
): CtbObjectPickerOption[] {
  if (onCreate === undefined || trimmed === '') return [];
  const exists = options.some((o) => o.label.toLocaleLowerCase() === trimmed.toLocaleLowerCase());
  return exists ? [] : [{ id: CREATE_KEY, label: createText(trimmed), trace: '' }];
}

/** Meaningful length: punctuation alone never satisfies the minimum (`"c."` is still one character). */
const meaningfulLength = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '').length;

/**
 * Deterministic relevance for search-first mode. Lower is better; ties break alphabetically then by id, so
 * the same query always produces the same order. No fuzzy matching and no search library - an ordered
 * substring match is what this population needs.
 */
function rankOption(o: CtbObjectPickerOption, q: string): number {
  const label = o.label.toLocaleLowerCase();
  const key = (o.trace ?? o.id).toLocaleLowerCase();
  const meta = (o.meta ?? '').toLocaleLowerCase();
  if (label === q) return 0;              // exact display name
  if (label.startsWith(q)) return 1;      // display name prefix
  if (key.startsWith(q)) return 2;        // canonical key prefix
  if (label.includes(q)) return 3;        // display name substring
  if (key.includes(q) || meta.includes(q)) return 4; // key / context substring
  return Number.POSITIVE_INFINITY;        // no match
}

/**
 * Rank, then CAP. Returns the rendered rows plus whether matches were dropped by the cap.
 * Pure, and shared by nothing else - search-first is the only mode that ranks.
 */
function searchFirstResults(
  options: readonly CtbObjectPickerOption[],
  trimmed: string,
  minQueryLength: number,
  maxResults: number,
) {
  if (meaningfulLength(trimmed) < minQueryLength) return { visible: [], overflow: false };
  const q = trimmed.toLocaleLowerCase();
  const ranked = options
    .map((o) => ({ o, r: rankOption(o, q) }))
    .filter((x) => Number.isFinite(x.r))
    .sort((a, b) => a.r - b.r
      || a.o.label.localeCompare(b.o.label, locale())
      || a.o.id.localeCompare(b.o.id));
  // Cap BEFORE rendering: a query matching hundreds of records still renders at most `maxResults`.
  return { visible: ranked.slice(0, maxResults).map((x) => x.o), overflow: ranked.length > maxResults };
}

/** The option rows - identical markup in both modes. */
function renderOption(item: CtbObjectPickerOption) {
  /* THE CREATE ROW IS AN ACTION, NOT A RECORD, and looks different: no second line and no key. Looking like a record
     it would offer to choose something that does not exist yet. */
  if (item.id === CREATE_KEY) {
    return (
      <ListBoxItem
        id={CREATE_KEY}
        textValue={item.label}
        className={`${styles.option} ${styles.create}`}
        data-ctb="object-picker-create"
      >
        <span className={styles.optionPrimary}>{item.label}</span>
      </ListBoxItem>
    );
  }
  return (
    <ListBoxItem
      id={item.id}
      // textValue is the clean NAME - so the collapsed field reads the name (not "name · id"),
      // and the search filters by name. meta/trace are display-only disambiguators.
      textValue={item.label}
      isDisabled={item.isDisabled}
      className={styles.option}
      data-ctb="object-picker-option"
    >
      {/* the raw id stays reachable as a hover title / value only - never forced into the visible row. */}
      <span className={styles.optionPrimary} title={item.id} data-ctb="object-picker-option-name">{item.label}</span>
      <span className={styles.optionSecondary}>
        {item.meta ? <span className={styles.optionMeta}>{item.meta}</span> : null}
        {/* trace: undefined → default to the id (DS default); '' → SUPPRESS (caller hides a raw key that must not
            appear on screen); a string → show it. */}
        {item.trace === '' ? null : <span className={styles.optionTrace}>{item.trace ?? item.id}</span>}
      </span>
    </ListBoxItem>
  );
}

/**
 * SEARCH-FIRST MODE - React Aria `Autocomplete`, not `ComboBox`.
 *
 * WHY A DIFFERENT PRIMITIVE. Search-first needs the first filtered result to be the genuinely ACTIVE
 * option, so Enter commits it. ComboBox cannot do this: `useComboBoxState` clears the focused key on
 * every input change (`if (inputValue !== lastValue) selectionManager.setFocusedKey(null)`), in an
 * effect that runs on every render. It has no auto-focus-first behaviour at all, so after typing
 * `aria-activedescendant` is null and its Enter handler has nothing to select - the keystroke did
 * nothing and fell through to the surrounding board shortcuts. Driving the focused key from outside
 * loses that race by construction, and committing the top result manually would be a fallback that
 * fires while no option is actually active.
 *
 * `Autocomplete` owns exactly this behaviour: it focuses the first item after a filter (its
 * `disableAutoFocusFirst` defaults to false), publishes a real `aria-activedescendant`, and on Enter
 * dispatches a click to the active option - the native selection path.
 */
function SearchFirstPicker({
  label, labelHidden, description, placeholder, options, selectedKey, onSelectionChange,
  isDisabled, isInvalid, errorMessage, emptyText, className,
  minQueryLength, maxResults, shortQueryText, overflowText, onCreate, createText = defaultCreateText,
}: Required<Pick<CtbObjectPickerProps, 'label' | 'options' | 'minQueryLength' | 'maxResults' | 'emptyText' | 'placeholder'>>
  & Omit<CtbObjectPickerProps, 'label' | 'options' | 'minQueryLength' | 'maxResults' | 'emptyText' | 'placeholder' | 'searchFirst'>) {
  const portalContainer = useFullscreenPortalContainer();
  const controlRef = useRef<HTMLDivElement | null>(null);

  /**
   * `null` = not searching, so the field displays the resolved label of the current value. A string = the user is
   * typing. Every exit from a search - commit, Escape, blur - returns to `null`, which is what makes Escape and blur
   * PRESERVE the previous value instead of blanking the field.
   */
  const [draft, setDraft] = useState<string | null>(null);
  const [isOpen, setOpen] = useState(false);

  const selectedLabel = options.find((o) => o.id === selectedKey)?.label ?? '';
  const trimmed = (draft ?? '').trim();
  const tooShort = meaningfulLength(trimmed) < minQueryLength;

  const found = useMemo(
    () => searchFirstResults(options, trimmed, minQueryLength, maxResults),
    [options, trimmed, minQueryLength, maxResults],
  );
  const { overflow } = found;
  /* THE CREATE ROW IS ADDED AFTER THE RESULT CAP: it is not a search result and must not push a match out. While the
     query is shorter than the minimum there is no such row at all. */
  const visible = tooShort ? found.visible : [...found.visible, ...createRow(options, trimmed, onCreate, createText)];

  const endSearch = () => { setDraft(null); setOpen(false); };

  /**
   * Abandoning a query restores the field to its current value - it never clears it.
   * A blur ends the search ONLY while the result list is closed. With the list open, a blur is not the user leaving:
   * opening the list moves DOM focus into React Aria's portaled overlay, and pressing an option blurs the input with a
   * null `relatedTarget` before the click lands. Ending the search there unmounted the list mid-click - the selection
   * never happened and the stray click fell through to the board, clearing the card and closing the inspector. While
   * the list is open, dismissal is the Popover's own job (outside press / Escape), which routes back here through
   * `onOpenChange`.
   */
  const onFieldBlur = () => { if (!isOpen) endSearch(); };

  const commit = (keys: Selection) => {
    const key = keys === 'all' ? null : ([...keys][0] as Key | undefined) ?? null;
    if (key == null) return;               // only the caller's own clear control clears a value
    // Dispatch BEFORE the popover closes.
    if (String(key) === CREATE_KEY) {
      // The typed text goes to the CALLER as a name: there is no record yet, so there is nothing to select.
      if (onCreate) onCreate(trimmed);
      endSearch();
      return;
    }
    if (onSelectionChange) onSelectionChange(String(key));
    endSearch();
  };

  // The helper is guidance for SEARCHING. Once a value is resolved and the user is not typing, the field is showing
  // that value, not an unfinished query - repeating "type at least 2 characters" under it is noise.
  const showHint = tooShort && shortQueryText && (draft !== null || !selectedKey);

  return (
    <Autocomplete
      inputValue={draft ?? selectedLabel}
      onInputChange={(v) => {
        setDraft(v);
        // Focus alone never opens a catalogue: the list appears only once the query earns it.
        setOpen(meaningfulLength(v.trim()) >= minQueryLength);
      }}
    >
      <TextField
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        data-ctb="object-picker"
        className={[styles.picker, className].filter(Boolean).join(' ')}
        /*
         * A commit keystroke belongs to this field alone. React Aria intercepts keys only while a
         * collection is CONNECTED - with no results the list is unmounted, and Enter then leaked to
         * the board/workspace shortcuts, clearing the card selection and closing the inspector.
         * Bubble phase, so React Aria has already handled the key.
         */
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.stopPropagation(); }}
      >
        <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
        <div className={styles.control} ref={controlRef}>
          {/* Select-on-focus so a resolved value is replaceable by typing straight away - the field
              is permanent, so it must never steal focus by auto-focusing. */}
          <Input
            className={styles.input}
            placeholder={placeholder}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={onFieldBlur}
            onKeyDown={(e) => { if (e.key === 'Escape') endSearch(); }}
            data-ctb="object-picker-input"
          />
          {/* No open-the-catalogue trigger - there is deliberately no catalogue to open. */}
        </div>
        {showHint ? (
          <Text slot="description" className={styles.description} data-ctb="object-picker-hint">{shortQueryText}</Text>
        ) : description ? (
          <Text slot="description" className={styles.description}>{description}</Text>
        ) : null}
        {errorMessage ? <FieldError className={styles.error}>{errorMessage}</FieldError> : null}
      </TextField>
      {/* data-ctb marks the PORTALED root as repository-owned: the shared platform scrollbar
          (layers.css) scopes to owned markers only, never to React Aria implementation attributes. */}
      <Popover
        triggerRef={controlRef}
        isOpen={isOpen}
        onOpenChange={(open) => { if (!open) endSearch(); }}
        isNonModal
        placement="bottom start"
        offset={6}
        data-ctb="popover"
        className={styles.popover}
        UNSTABLE_portalContainer={portalContainer}
      >
        <ListBox
          className={styles.listbox}
          items={visible}
          selectionMode="single"
          selectedKeys={selectedKey ? [selectedKey] : []}
          onSelectionChange={commit}
          renderEmptyState={() => (
            <div className={styles.empty} data-ctb="object-picker-empty">{emptyText}</div>
          )}
        >
          {renderOption}
        </ListBox>
        {/* Truthful, non-interactive, and NOT a count: reporting the exact total would mean a second
            pass over the population this mode exists to avoid materialising. */}
        {overflow ? <div className={styles.overflow} data-ctb="object-picker-overflow">{overflowText}</div> : null}
      </Popover>
    </Autocomplete>
  );
}

/**
 * SEARCH-IN-LIST MODE - React Aria `Select` with an `Autocomplete` in its list.
 * Why not ComboBox: there the field IS the search, while people look for a search box where they are looking - in the
 * open list. Why not search-first: that one is silent until two characters, while here the whole list opens and
 * narrows as you type, so it answers "what can be chosen at all" at once.
 * The primitive filters by itself (case-insensitive substring of the name and the second line); the create row is at
 * the end, as in browse mode.
 */
function ListSearchPicker({
  label, labelHidden, description, placeholder, options, selectedKey, onSelectionChange,
  isDisabled, isInvalid, errorMessage, emptyText, className, onCreate, createText = defaultCreateText,
  searchPlaceholder = t('Find…', 'Найти…'),
}: Required<Pick<CtbObjectPickerProps, 'label' | 'options' | 'emptyText' | 'placeholder'>>
  & Omit<CtbObjectPickerProps, 'label' | 'options' | 'emptyText' | 'placeholder' | 'searchFirst' | 'searchInList'>) {
  const portalContainer = useFullscreenPortalContainer();
  const [query, setQuery] = useState('');
  const [isOpen, setOpen] = useState(false);
  const trimmed = query.trim();
  const contains = (haystack: string, needle: string) => haystack.toLocaleLowerCase().includes(needle.toLocaleLowerCase());
  const matched = useMemo(
    () => (trimmed === '' ? options : options.filter((o) => contains(o.label, trimmed) || contains(o.meta ?? '', trimmed))),
    [options, trimmed],
  );
  const visible = [...matched, ...createRow(options, trimmed, onCreate, createText)];
  const selectedLabel = options.find((o) => o.id === selectedKey)?.label ?? '';

  return (
    <AriaSelect
      selectedKey={selectedKey ?? null}
      onSelectionChange={(key: Key | null) => {
        if (key == null) return; // only the caller's own clear option clears a value
        if (String(key) === CREATE_KEY) {
          if (onCreate) onCreate(trimmed);
        } else if (onSelectionChange) {
          onSelectionChange(String(key));
        }
        setQuery('');
      }}
      isOpen={isOpen}
      // A closed list forgets the query: the next opening shows everything, not the previous selection.
      onOpenChange={(open) => {
        setOpen(open);
        if (!open) setQuery('');
      }}
      isDisabled={isDisabled || (options.length === 0 && onCreate === undefined)}
      isInvalid={isInvalid}
      data-ctb="object-picker"
      data-ctb-picker-mode="search-in-list"
      className={[styles.picker, className].filter(Boolean).join(' ')}
    >
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      <Button className={`${styles.control} ${styles.selectTrigger}`} data-ctb="object-picker-trigger">
        <span className={selectedLabel === '' ? `${styles.valueText} ${styles.valuePlaceholder}` : styles.valueText} data-ctb="object-picker-value">
          {selectedLabel === '' ? placeholder : selectedLabel}
        </span>
        <span className={styles.trigger} aria-hidden="true">
          <CtbIcon name="chevron-down" size="sm" className={styles.chevron} />
        </span>
      </Button>
      {description ? <Text slot="description" className={styles.description}>{description}</Text> : null}
      {errorMessage ? <FieldError className={styles.error}>{errorMessage}</FieldError> : null}
      <Popover
        placement="bottom start"
        offset={6}
        data-ctb="popover"
        className={styles.popover}
        UNSTABLE_portalContainer={portalContainer}
      >
        <Autocomplete inputValue={query} onInputChange={setQuery}>
          <SearchField aria-label={searchPlaceholder} autoFocus className={styles.search}>
            <CtbIcon name="search" size="sm" className={styles.chevron} />
            {/* ESCAPE CLOSES THE LIST THE FIRST TIME. The search field alone only clears the text on Escape and leaves
                the list open - and while it is open the whole page under it is inert. */}
            <Input
              className={styles.searchInput}
              placeholder={searchPlaceholder}
              data-ctb="object-picker-search"
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.preventDefault();
                setOpen(false);
                setQuery('');
              }}
            />
          </SearchField>
          <ListBox
            className={styles.listbox}
            items={visible}
            renderEmptyState={() => (
              <div className={styles.empty} data-ctb="object-picker-empty">{emptyText}</div>
            )}
          >
            {renderOption}
          </ListBox>
        </Autocomplete>
      </Popover>
    </AriaSelect>
  );
}

export function CtbObjectPicker({
  label,
  labelHidden,
  description,
  placeholder = t('Search records…', 'Поиск записи…'),
  options,
  selectedKey,
  onSelectionChange,
  isDisabled,
  isInvalid,
  errorMessage,
  emptyText = t('Nothing found', 'Ничего не найдено'),
  className,
  info,
  searchFirst = false,
  minQueryLength = 2,
  maxResults = 8,
  shortQueryText = t('Type at least 2 characters', 'Введите минимум 2 символа'),
  overflowText = t('Refine the query: there are more matches', 'Уточните запрос, найдено больше совпадений'),
  onCreate,
  createText = defaultCreateText,
  searchInList = false,
  searchPlaceholder,
}: CtbObjectPickerProps) {
  // Keep the listbox overlay inside document.fullscreenElement in browser fullscreen (shared overlay utility).
  const portalContainer = useFullscreenPortalContainer();

  // TYPING MUST FILTER. React Aria applies its own filter only to an UNCONTROLLED collection
  // (`defaultItems`); with a controlled `items` prop - which this picker needs, so the list tracks its source
  // record set as it changes - the caller owns filtering. Without this the search input accepted text and
  // changed nothing, which is what the header above has always claimed it does.
  //
  // `defaultItems` is not the fix: it would freeze the collection, and the list must follow live data (a
  // record archived at the source has to leave the options).
  // Case- and locale-insensitive substring match. Deliberately NOT `react-aria`'s `useFilter`: only
  // `react-aria-components` is a declared dependency here, and reaching into the transitive `react-aria`
  // package would add an undeclared one.
  const contains = (haystack: string, needle: string) =>
    haystack.toLocaleLowerCase().includes(needle.toLocaleLowerCase());
  const selectedLabel = options.find((o) => o.id === selectedKey)?.label ?? '';

  const [query, setQuery] = useState('');
  const trimmed = query.trim();

  const matched = useMemo(() => {
    if (!trimmed || trimmed === selectedLabel) return options;
    return options.filter((o) => contains(o.label, trimmed) || contains(o.meta ?? '', trimmed) || contains(o.trace ?? o.id, trimmed));
  }, [options, trimmed, selectedLabel]);
  /* THE CREATE ROW IS AT THE END OF THE LIST: the matches are on top, and if the needed record is among them, "create"
     must not catch the first press. A query equal to the selected label removes it: there is nothing to create. */
  const visible = [...matched, ...createRow(options, trimmed === selectedLabel ? '' : trimmed, onCreate, createText)];

  if (searchInList) {
    return withFieldInfo(
      <ListSearchPicker
        label={label}
        labelHidden={labelHidden}
        description={description}
        placeholder={placeholder}
        options={options}
        selectedKey={selectedKey}
        onSelectionChange={onSelectionChange}
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        errorMessage={errorMessage}
        emptyText={emptyText}
        className={className}
        onCreate={onCreate}
        createText={createText}
        {...(searchPlaceholder !== undefined ? { searchPlaceholder } : {})}
      />,
      info,
      labelHidden,
    );
  }

  // Search-first is a DIFFERENT React Aria primitive, not a variation of the ComboBox below; browse mode is not
  // affected by that split.
  if (searchFirst) {
    return withFieldInfo(
      <SearchFirstPicker
        label={label}
        labelHidden={labelHidden}
        description={description}
        placeholder={placeholder}
        options={options}
        selectedKey={selectedKey}
        onSelectionChange={onSelectionChange}
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        errorMessage={errorMessage}
        emptyText={emptyText}
        className={className}
        minQueryLength={minQueryLength}
        maxResults={maxResults}
        shortQueryText={shortQueryText}
        overflowText={overflowText}
        onCreate={onCreate}
        createText={createText}
      />,
      info,
      labelHidden,
    );
  }

  const control = (
    <AriaComboBox
      selectedKey={selectedKey ?? null}
      /* THE SELECTED VALUE IS VISIBLE AT ONCE, NOT AFTER THE FIRST OPENING OF THE LIST. A combobox builds its
         collection from the `ListBox`, which lives INSIDE the popover: until the list has been opened there is nowhere
         to find the label of the selected key, and the field shows its placeholder over a real value.
         `defaultInputValue` gives the field its initial text and leaves the input under React Aria's control. */
      defaultInputValue={selectedLabel}
      onSelectionChange={(key: Key | null) => {
        if (key != null && String(key) === CREATE_KEY) {
          // The typed text goes to the CALLER as a name: there is no record yet, so there is nothing to select.
          if (onCreate) onCreate(trimmed);
          return;
        }
        if (onSelectionChange) onSelectionChange(key == null ? null : String(key));
      }}
      onInputChange={setQuery}
      /* AN EMPTY LIST DOES NOT DISABLE THE FIELD IF RECORDS CAN BE CREATED. Otherwise the first record can never be
         created: the list is empty → the field is disabled → there is nowhere to type a name. */
      isDisabled={isDisabled || (options.length === 0 && onCreate === undefined)}
      isInvalid={isInvalid}
      items={visible}
      allowsEmptyCollection
      menuTrigger="input"
      data-ctb="object-picker"
      className={[styles.picker, className].filter(Boolean).join(' ')}
    >
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      <div className={styles.control}>
        {/* The visible input is the search field; the trigger toggles the full list. */}
        <Input className={styles.input} placeholder={placeholder} data-ctb="object-picker-input" />
        <Button className={styles.trigger} data-ctb="object-picker-trigger">
          <CtbIcon name="chevron-down" size="sm" className={styles.chevron} />
        </Button>
      </div>
      {description ? <Text slot="description" className={styles.description}>{description}</Text> : null}
      {errorMessage ? <FieldError className={styles.error}>{errorMessage}</FieldError> : null}
      {/* data-ctb marks the PORTALED root as repository-owned: the shared platform scrollbar
          (layers.css) scopes to owned markers only, never to React Aria implementation attributes. */}
      <Popover
        placement="bottom start"
        offset={6}
        data-ctb="popover"
        className={styles.popover}
        UNSTABLE_portalContainer={portalContainer}
      >
        {/* No `items` here: the ListBox consumes the ComboBox's FILTERED collection from context. */}
        <ListBox
          className={styles.listbox}
          renderEmptyState={() => (
            <div className={styles.empty} data-ctb="object-picker-empty">{emptyText}</div>
          )}
        >
          {renderOption}
        </ListBox>
      </Popover>
    </AriaComboBox>
  );

  return withFieldInfo(control, info, labelHidden);
}
