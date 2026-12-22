// Creating and editing a card. The stage changes here too, in one write with the other fields: "added criteria and moved to
// Discovery" is one action, and the server checks it whole. Stages that are closed now are disabled and say why.
//
// The action bar is on top and sticky, so Save is visible wherever the text is.

import { useEffect, useMemo, useState } from 'react';
import { parseDate } from '@internationalized/date';
import {
  CtbButton,
  CtbCheckbox,
  CtbDatePicker,
  CtbIcon,
  CtbIconButton,
  CtbRadioGroup,
  CtbSelect,
  CtbTextArea,
  CtbTextField,
} from '../design-system';
import { DATA_CLASSES, LIMITS, STAGES, TRACKS, hasCriteria, isReturn, isValidDate, localIso, moveRefusal } from '../domain/board';
import { lang, t } from '../i18n';
import type { Board, Card, CardFields, Criterion, DataClassId, StageId, TrackId } from '../domain/board';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

interface FormState extends CardFields {
  stage: StageId;
  /** The estimate as typed: millions of tokens, a comma or a point. Empty means a forecast from history. */
  estimate: string;
  /** Pull requests as typed: "14, 15". */
  pulls: string;
}

/** "40" or "2.5" (million tokens) to tokens. Empty is `null`, not a number is `undefined`. */
export function parseEstimate(text: string): number | null | undefined {
  const typed = text.trim().replace(',', '.');
  if (typed === '') return null;
  const n = Number(typed);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return undefined;
  return n === 0 ? null : Math.round(n * 1_000_000);
}

/** "14, #15" to numbers; `undefined` when something in it is not a number. */
export function parsePulls(text: string): number[] | undefined {
  const typed = text.split(/[\s,;#]+/).filter(Boolean);
  return typed.every((n) => /^[1-9]\d{0,8}$/.test(n)) ? [...new Set(typed.map(Number))] : undefined;
}

const estimateText = (tokens: number | null | undefined) => (tokens ? String(tokens / 1_000_000).replace('.', lang() === 'ru' ? ',' : '.') : '');

const emptyRow = (): Criterion => ({ text: '', done: false });

function initialState(card: Card | null, fields: Partial<CardFields> = {}): FormState {
  if (card === null) {
    return {
      title: '',
      track: 'small',
      data_class: 'internal',
      criteria: [emptyRow()],
      ok_owner: '',
      date: localIso(new Date()).slice(0, 10),
      state: '',
      next: '',
      section: '',
      record: '',
      stage: 'inbox',
      estimate: '',
      pulls: '',
      ...fields,
    };
  }
  return {
    title: card.title,
    track: card.track,
    data_class: card.data_class,
    criteria: card.criteria.length ? card.criteria.map((c) => ({ ...c })) : [emptyRow()],
    ok_owner: card.ok_owner,
    date: card.date,
    state: card.state,
    next: card.next,
    section: card.section,
    record: card.record,
    stage: card.stage,
    estimate: estimateText(card.estimate_tokens),
    pulls: (card.pull_requests ?? []).join(', '),
  };
}

/** What goes to the server: empty rows are not criteria. */
const cleanCriteria = (rows: Criterion[]) => rows.filter((c) => c.text.trim() !== '');
const snapshot = (s: FormState) => JSON.stringify({ ...s, criteria: cleanCriteria(s.criteria) });

export interface CardFormProps {
  /** `null` means a new card in Inbox. */
  readonly card: Card | null;
  /** What is already known about a new card: its section, its title typed on the board. */
  readonly fields?: Partial<CardFields>;
  readonly board: Board;
  /** Saved: the window decides whether to close or return to the card. */
  readonly onDone: () => void;
  readonly onCancel: () => void;
}

export function CardForm({ card, fields: known, board, onDone, onCancel }: CardFormProps) {
  const { createCard, updateCard, saving, gateOf, setUnsaved } = useKanban();
  const [form, setForm] = useState<FormState>(() => initialState(card, known));
  const [initial] = useState(() => snapshot(initialState(card)));
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [why, setWhy] = useState('');
  const goesBack = card !== null && isReturn(card.stage, form.stage);

  const dirty = snapshot(form) !== initial;
  useEffect(() => {
    setUnsaved(dirty);
    return () => setUnsaved(false);
  }, [dirty, setUnsaved]);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setConfirmCancel(false);
    setError(null);
  };
  const setRow = (i: number, patch: Partial<Criterion>) => set('criteria', form.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  /* Where the card can go WITH WHAT IS IN THE FORM NOW: the same rule as on the server. */
  const stageItems = useMemo(() => {
    if (card === null) return [];
    const probe = { id: card.id, stage: card.stage, criteria: cleanCriteria(form.criteria), track: form.track, data_class: form.data_class };
    return STAGES.map((s) => {
      const refusal = s.id === card.stage ? null : moveRefusal(board, probe, s.id, gateOf(card.id));
      return { id: s.id, label: refusal ? `${s.title} - ${t('closed', 'закрыто')}` : s.title, isDisabled: refusal !== null, hint: refusal?.message ?? s.hint };
    });
  }, [board, card, form.criteria, form.data_class, form.track, gateOf]);

  const cancel = () => {
    if (dirty && !confirmCancel) {
      setConfirmCancel(true);
      return;
    }
    setUnsaved(false);
    onCancel();
  };

  const save = async () => {
    if (form.title.trim() === '') {
      setTitleError(t('The card needs a title.', 'Нужно название карточки.'));
      return;
    }
    if (!isValidDate(form.date)) {
      setError(t('The date must look like YYYY-MM-DD.', 'Дата - в виде ГГГГ-ММ-ДД.'));
      return;
    }
    const estimate = parseEstimate(form.estimate);
    if (estimate === undefined) {
      setError(t('The estimate is a number of million tokens, such as 40 or 2.5. Empty means a forecast from history.', 'Оценка расхода - число миллионов токенов, например 40 или 2,5. Пусто - прогноз по истории.'));
      return;
    }
    const pulls = parsePulls(form.pulls);
    if (pulls === undefined) {
      setError(t('Pull requests are numbers, such as 14 or 14, 15.', 'Pull request\'ы - номера, например 14 или 14, 15.'));
      return;
    }
    const { stage, estimate: _typed, pulls: _pulls, ...rest } = form;
    // The estimate is sent only when touched, or every edited card would get an empty field in the file.
    const touched = estimate !== (card?.estimate_tokens ?? null);
    const relinked = JSON.stringify(pulls) !== JSON.stringify(card?.pull_requests ?? []);
    const fields: CardFields = { ...rest, criteria: cleanCriteria(form.criteria), ...(touched ? { estimate_tokens: estimate } : {}), ...(relinked ? { pull_requests: pulls } : {}) };
    const r = card === null ? await createCard(fields) : await updateCard(card.id, { ...fields, stage }, goesBack ? why : undefined);
    if (r.ok) {
      setUnsaved(false);
      onDone();
    } else setError(r.message);
  };

  const gated = card !== null && form.stage !== 'inbox' && !hasCriteria({ criteria: cleanCriteria(form.criteria) });

  return (
    <form
      className={styles.form}
      data-kanban-card-form={card?.id ?? 'new'}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className={styles.panelActions} data-dirty={dirty ? '' : undefined}>
        <span className={styles.panelState}>
          {confirmCancel ? t('There are unsaved changes', 'Есть несохранённые изменения') : dirty ? t('Changed', 'Изменено') : card === null ? t('Goes to Inbox', 'Встанет в Inbox') : t('No changes', 'Без изменений')}
        </span>
        <span className={styles.panelButtons}>
          <CtbButton variant="quiet" size="sm" onPress={cancel}>
            {confirmCancel ? t('Discard changes', 'Отменить без сохранения') : t('Cancel', 'Отмена')}
          </CtbButton>
          <CtbButton variant="primary" size="sm" type="submit" isLoading={saving} data-kanban-save="">
            {card === null ? t('Create in Inbox', 'Завести в Inbox') : t('Save', 'Сохранить')}
          </CtbButton>
        </span>
        {/* Inside the bar that never scrolls away: the field that was refused may be at the very end of the form. */}
        {error ? (
          <p className={`${styles.dialogError} ${styles.panelError}`} role="alert" data-kanban-dialog-error="">
            {error}
          </p>
        ) : null}
      </div>

      <CtbTextField
        label={t('Title', 'Название')}
        isRequired
        value={form.title}
        onChange={(v) => {
          set('title', v);
          setTitleError(null);
        }}
        isInvalid={titleError !== null}
        errorMessage={titleError ?? undefined}
      />
      <CtbRadioGroup
        label={t('Task size', 'Размер задачи')}
        variant="segmented"
        orientation="horizontal"
        items={TRACKS.map((x) => ({ value: x.id, label: x.title }))}
        value={form.track}
        onChange={(v) => set('track', v as TrackId)}
      />
      <CtbSelect
        label={t('Data class', 'Класс данных')}
        items={DATA_CLASSES.map((d) => ({ id: d.id, label: d.title }))}
        selectedKey={form.data_class}
        onSelectionChange={(v) => set('data_class', v as DataClassId)}
      />

      <fieldset className={styles.criteria} data-kanban-criteria="">
        <legend className={styles.criteriaLegend}>{t('Acceptance criteria', 'Критерии приёмки')}</legend>
        <p className={styles.criteriaNote}>{t('Without them the card does not leave Inbox. A check mark means the criterion was verified.', 'Без них карточка не уходит дальше Inbox. Отметка - критерий проверен.')}</p>
        {form.criteria.map((row, i) => (
          <div key={i} className={styles.criterionRow}>
            <CtbCheckbox labelHidden isSelected={row.done} onChange={(done) => setRow(i, { done })}>
              {t(`Criterion ${i + 1} is verified`, `Критерий ${i + 1} проверен`)}
            </CtbCheckbox>
            <CtbTextField
              label={t(`Criterion ${i + 1}`, `Критерий ${i + 1}`)}
              labelHidden
              placeholder={t('What must be true to say OK', 'Что должно быть правдой, чтобы сказать "ок"')}
              value={row.text}
              onChange={(text) => setRow(i, { text })}
            />
            <CtbIconButton
              icon="delete"
              tone="destructive"
              label={t(`Remove criterion ${i + 1}`, `Убрать критерий ${i + 1}`)}
              onPress={() => set('criteria', form.criteria.length > 1 ? form.criteria.filter((_, j) => j !== i) : [emptyRow()])}
            />
          </div>
        ))}
        <CtbButton
          variant="quiet"
          size="sm"
          className={styles.addCriterion}
          isDisabled={form.criteria.length >= LIMITS.criteria}
          onPress={() => set('criteria', [...form.criteria, emptyRow()])}
        >
          <CtbIcon name="plus" size="sm" />
          {t('Add a criterion', 'Добавить критерий')}
        </CtbButton>
      </fieldset>

      <div className={styles.formRow}>
        <CtbTextField label={t('Who says OK', 'Владелец слова "ок"')} description={t('Who accepts the work.', 'Кто принимает работу.')} value={form.ok_owner} onChange={(v) => set('ok_owner', v)} />
        <CtbDatePicker
          label={t('Date', 'Дата')}
          value={isValidDate(form.date) ? parseDate(form.date) : null}
          onChange={(v) => set('date', v === null ? '' : v.toString())}
        />
      </div>

      {card !== null ? (
        <CtbSelect
          label={t('Stage', 'Стадия')}
          items={stageItems}
          selectedKey={form.stage}
          onSelectionChange={(v) => set('stage', v as StageId)}
          isInvalid={gated}
          errorMessage={gated ? t('A card without acceptance criteria does not leave Inbox.', 'Без критериев приёмки карточка не уходит дальше Inbox.') : undefined}
        />
      ) : null}
      {goesBack ? (
        <CtbTextField
          label={t('What has to be redone', 'Что переделать')}
          description={t('One line. It stays in the history of the card, and the agent reads it.', 'Одной строкой. Она останется в истории карточки, и агент её прочтёт.')}
          value={why}
          onChange={(v) => {
            setWhy(v);
            setError(null);
          }}
        />
      ) : null}

      <CtbTextField label={t('State', 'Состояние')} description={t('What is true about the work right now, in one line.', 'Что сейчас правда о работе - одной строкой.')} value={form.state} onChange={(v) => set('state', v)} />
      <CtbTextField label={t('Next', 'Что дальше')} value={form.next} onChange={(v) => set('next', v)} />
      <CtbTextField label={t('Section', 'Раздел')} description={t(`The backlog topic this card belongs to. A new one: up to ${LIMITS.newSection} characters.`, `Тема бэклога, к которой относится карточка. Новая - до ${LIMITS.newSection} знаков.`)} value={form.section} onChange={(v) => set('section', v)} />
      <CtbTextField
        label="Pull request"
        description={t('Its number on GitHub. Not needed when the card id is in the title or the branch: it is found by itself.', 'Номер на GitHub. Не нужен, если номер карточки есть в заголовке или в названии ветки: тогда он найдётся сам.')}
        value={form.pulls}
        onChange={(v) => set('pulls', v)}
      />
      <CtbTextField
        label={t('Estimated spend, million tokens', 'Оценка расхода, млн токенов')}
        numeric
        description={t('All tokens an agent will use on the task; most of them are cache reads. Empty means a forecast from accepted cards of the same size.', 'Сколько токенов уйдёт на задачу у агента, всего (чтение из кэша - большая часть). Пусто - прогноз по принятым карточкам того же размера.')}
        value={form.estimate}
        onChange={(v) => set('estimate', v)}
      />
      <CtbTextArea
        label={t('Description', 'Описание')}
        description={t('Sections: **What it is.** text; steps "1. do this" with "→ what you see" under them; check marks "- [ ]"; the commit message in a ```commit block.', 'Разделы: **Что это.** текст; шаги "1. сделать" и под ними "→ что увидите"; отметки "- [ ]"; сообщение коммита - блоком ```commit.')}
        rows={10}
        value={form.record}
        onChange={(v) => set('record', v)}
        className={styles.recordInput}
      />
      <button type="submit" hidden />
    </form>
  );
}
