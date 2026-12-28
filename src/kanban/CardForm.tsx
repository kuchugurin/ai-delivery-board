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
  CtbFieldInfo,
  CtbIcon,
  CtbIconButton,
  CtbRadioGroup,
  CtbSelect,
  CtbTextArea,
  CtbTextField,
} from '../design-system';
import { CHECKERS, DATA_CLASSES, LIMITS, STAGES, TRACKS, hasCriteria, isReturn, isValidDate, milestoneOf } from '../domain/board';
import { t } from '../i18n';
import type { Board, Card, CardFields, CheckerId, Criterion, DataClassId, StageId, TrackId } from '../domain/board';
import { cardOf, changed, cleanCriteria, emptyRow, fieldName, follow, formOf, marked, milestoneAlong, newForm, parseEstimate, parsePulls, patchOf } from './form';
import type { FormKey, FormState } from './form';
import { whyNot } from './abilities';
import { useKanban } from './KanbanProvider';
import { milestoneTitle, milestonesFor } from './view';
import styles from './Kanban.module.css';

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
  const { createCard, updateCard, saving, setUnsaved, can } = useKanban();
  const [form, setForm] = useState<FormState>(() => (card === null ? newForm(known) : formOf(card)));
  const [seen, setSeen] = useState(card);
  /** Fields that the person and somebody else have both changed. */
  const [clashes, setClashes] = useState<readonly FormKey[]>([]);
  if (card !== null && seen !== null && card !== seen) {
    const next = follow(form, formOf(seen), formOf(card));
    setSeen(card);
    setForm(next.form);
    setClashes((was) => [...new Set([...was, ...next.clashes])]);
  }
  /** What the form differs from: the card in the file, or an empty one. What was known beforehand counts as typed. */
  const [blank] = useState(newForm);
  const edited = changed(form, card === null ? blank : formOf(card));
  const clashing = clashes.filter((key) => edited.includes(key));
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [why, setWhy] = useState('');
  /** Rows whose result and checker the person has unfolded. A row with a result is open by itself. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<number>>(new Set());
  const goesBack = card !== null && isReturn(card.stage, form.stage);

  const dirty = edited.length > 0;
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
  const mark = (i: number, as: 'done' | 'failed' | null) => set('criteria', form.criteria.map((c, j) => (j === i ? marked(c, card?.criteria.find((x) => x.text === c.text), as) : c)));
  const isOpen = (c: Criterion, i: number) => unfolded.has(i) || c.failed === true || c.result !== undefined;

  /* Where the card can go WITH WHAT IS IN THE FORM NOW: the same rule as on the server. */
  const stageItems = useMemo(() => {
    if (card === null) return [];
    const probe = { id: card.id, stage: card.stage, criteria: cleanCriteria(form.criteria), track: form.track, data_class: form.data_class, section: form.section, requirements: card.requirements };
    return STAGES.map((s) => {
      const refusal = s.id === card.stage ? null : whyNot(board, probe, s.id, can);
      return { id: s.id, label: refusal ? `${s.title} - ${t('closed', 'закрыто')}` : s.title, isDisabled: refusal !== null, hint: refusal ?? s.hint };
    });
  }, [board, can, card, form.criteria, form.data_class, form.section, form.track]);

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
    if (card !== null && !dirty) {
      onDone();
      return;
    }
    const r = card === null ? await createCard(cardOf(form, blank, board)) : await updateCard(card.id, patchOf(form, formOf(card)), goesBack ? why : undefined);
    if (r.ok) {
      setUnsaved(false);
      onDone();
      return;
    }
    // Both have changed one field: that message stands in the bar by itself.
    const theirs = card === null ? undefined : r.fresh?.cards.find((c) => c.id === card.id);
    setError(card !== null && theirs !== undefined && follow(form, formOf(card), formOf(theirs)).clashes.length > 0 ? null : r.message);
  };

  const milestones = milestonesFor(board, card?.milestone, form.milestone);
  /** Only the one who leads takes a card out of its milestone or puts it into another one. */
  const tied = !can.lead && milestoneOf(board, card?.milestone) !== undefined;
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
          {confirmCancel ? t('There are unsaved changes', 'Есть несохранённые изменения') : dirty ? t('Changed', 'Изменено') : card === null ? null : t('No changes', 'Без изменений')}
        </span>
        <span className={styles.panelButtons}>
          <CtbButton variant="quiet" size="sm" onPress={cancel}>
            {confirmCancel ? t('Discard changes', 'Отменить без сохранения') : t('Cancel', 'Отмена')}
          </CtbButton>
          <CtbButton variant="primary" size="sm" type="submit" isLoading={saving} data-kanban-save="">
            {card === null ? t('Create', 'Создать') : t('Save', 'Сохранить')}
          </CtbButton>
        </span>
        {/* Inside the bar that never scrolls away: the field that was refused may be at the very end of the form. */}
        {error ? (
          <p className={`${styles.dialogError} ${styles.panelError}`} role="alert" data-kanban-dialog-error="">
            {error}
          </p>
        ) : null}
        {clashing.length > 0 ? (
          <p className={`${styles.dialogError} ${styles.panelError}`} role="alert" data-kanban-clash="">
            {t(
              `Somebody else has changed this meanwhile: ${clashing.map(fieldName).join(', ')}. Save puts your version over theirs, Cancel shows theirs.`,
              `Пока вы правили, это изменил кто-то ещё: ${clashing.map(fieldName).join(', ')}. "Сохранить" запишет ваше поверх, "Отмена" покажет новое.`,
            )}
          </p>
        ) : null}
      </div>

      {/* The fields stand by the question they answer: what the task is, how it will be accepted, how the work goes, what it is
          linked to and costs. The card itself shows them in the same order. */}
      <div className={styles.formGroup}>
        <CtbTextField
          label={t('Title', 'Название')}
          isRequired
          autoFocus={card === null}
          value={form.title}
          onChange={(v) => {
            set('title', v);
            setTitleError(null);
          }}
          isInvalid={titleError !== null}
          errorMessage={titleError ?? undefined}
        />
        <div className={styles.formRow}>
          <CtbRadioGroup
            label={t('Task size', 'Размер задачи')}
            variant="segmented"
            isFilled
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
        </div>
        <div className={styles.formRow}>
          <CtbTextField
            label={t('Section', 'Раздел')}
            info={<CtbFieldInfo label={t('Section', 'Раздел')} meaning={t(`The backlog topic this card belongs to. A new one: up to ${LIMITS.newSection} characters.`, `Тема бэклога, к которой относится карточка. Новая - до ${LIMITS.newSection} знаков.`)} />}
            value={form.section}
            onChange={(v) => set('section', v)}
          />
          <CtbDatePicker
            label={t('Date', 'Дата')}
            value={form.date === '' ? null : parseDate(form.date)}
            onChange={(v) => set('date', v === null ? '' : v.toString())}
          />
        </div>
        {milestones.length > 0 ? (
          <CtbSelect
            label={fieldName('milestone')}
            info={tied ? <CtbFieldInfo label={fieldName('milestone')} meaning={t('The one who accepts work here takes a card out of its milestone or moves it to another one.', 'Убрать карточку из точки или перенести в другую может тот, кто принимает здесь работу.')} /> : undefined}
            items={[{ id: 'none', label: t('No milestone', 'Без точки'), dividerAfter: true }, ...milestones.map((m) => ({ id: m.id, label: milestoneTitle(m) }))]}
            selectedKey={milestoneOf(board, form.milestone)?.id ?? 'none'}
            isDisabled={tied}
            onSelectionChange={(v) => set('milestone', v === 'none' ? '' : v)}
          />
        ) : null}
      </div>

      <fieldset className={`${styles.formGroup} ${styles.criteria}`} data-kanban-criteria="">
        <legend className={styles.formHead}>{t('Acceptance criteria', 'Критерии приёмки')}</legend>
        <p className={styles.criteriaNote}>
          {t('Without a criterion the card does not leave Inbox.', 'Без критерия карточка не уйдёт из Inbox.')}
        </p>
        {form.criteria.map((row, i) => (
          <div key={i} className={styles.criterionRow}>
            <CtbCheckbox labelHidden isSelected={row.done} onChange={(done) => mark(i, done ? 'done' : null)}>
              {t(`Criterion ${i + 1} is verified`, `Критерий ${i + 1} проверен`)}
            </CtbCheckbox>
            <CtbTextArea
              label={t(`Criterion ${i + 1}`, `Критерий ${i + 1}`)}
              labelHidden
              isLine
              placeholder={t('What you expect: an email arrives after every payment', 'Что должно получиться: письмо приходит после каждой оплаты')}
              value={row.text}
              onChange={(text) => setRow(i, { text })}
            />
            {isOpen(row, i) ? null : (
              <CtbIconButton icon="list-checks" label={t(`Result and who checks criterion ${i + 1}`, `Результат и кто проверяет критерий ${i + 1}`)} onPress={() => setUnfolded(new Set([...unfolded, i]))} />
            )}
            <CtbIconButton
              icon="delete"
              tone="destructive"
              className={styles.criterionRemove}
              label={t(`Remove criterion ${i + 1}`, `Убрать критерий ${i + 1}`)}
              onPress={() => {
                setUnfolded(new Set());
                set('criteria', form.criteria.length > 1 ? form.criteria.filter((_, j) => j !== i) : [emptyRow()]);
              }}
            />
            {isOpen(row, i) ? (
              <div className={styles.criterionDetails}>
                <CtbTextField
                  label={t(`Result of criterion ${i + 1}`, `Результат по критерию ${i + 1}`)}
                  labelHidden
                  placeholder={t('What came out: 40 of 40', 'Что получилось: 40 из 40')}
                  value={row.result ?? ''}
                  onChange={(result) => setRow(i, { result })}
                />
                <CtbSelect
                  label={t(`Who checks criterion ${i + 1}`, `Кто проверяет критерий ${i + 1}`)}
                  labelHidden
                  items={[{ id: 'anyone', label: t('Any agent', 'Любой агент') }, ...CHECKERS.map((c) => ({ id: c.id, label: c.title }))]}
                  selectedKey={row.check_by ?? 'anyone'}
                  onSelectionChange={(v) => setRow(i, { check_by: v === 'anyone' ? undefined : (v as CheckerId) })}
                />
                <CtbCheckbox isSelected={row.failed === true} onChange={(failed) => mark(i, failed ? 'failed' : null)}>
                  {t('Does not hold', 'Не выполнен')}
                </CtbCheckbox>
              </div>
            ) : null}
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

      <fieldset className={styles.formGroup}>
        <legend className={styles.formHead}>{t('Work', 'Ход работы')}</legend>
        <div className={styles.formRow}>
          {card !== null ? (
            <CtbSelect
              label={t('Stage', 'Стадия')}
              items={stageItems}
              selectedKey={form.stage}
              onSelectionChange={(v) => set('stage', v as StageId)}
              isInvalid={gated}
              errorMessage={gated ? t('Without a criterion the card does not leave Inbox.', 'Без критерия карточка не уйдёт из Inbox.') : undefined}
            />
          ) : null}
          <CtbTextField
            label={t('Who accepts', 'Кто принимает')}
            info={
              // Where a person is alone with the board, there is nothing to explain.
              can.folder ? undefined : (
                <CtbFieldInfo
                  label={t('Who accepts', 'Кто принимает')}
                  meaning={t('This is a note. Anyone with the right can accept.', 'Это пометка. Принять может каждый, у кого есть право.')}
                />
              )
            }
            value={form.ok_owner}
            onChange={(v) => set('ok_owner', v)}
          />
        </div>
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
        <CtbTextArea isLine label={t('State', 'Состояние')} placeholder={t('How it is going: on hold, waiting for the payment key', 'Как идёт работа: стоит, ждём ключ от оплаты')} value={form.state} onChange={(v) => set('state', v)} />
        <CtbTextArea isLine label={t('Next', 'Что дальше')} placeholder={t('The next step', 'Следующий шаг')} value={form.next} onChange={(v) => set('next', v)} />
      </fieldset>

      <fieldset className={styles.formGroup}>
        <legend className={styles.formHead}>{t('Links and spend', 'Связи и расход')}</legend>
        <div className={styles.formRow}>
          <CtbTextField
            label={t('Fixes', 'Что исправляет')}
            info={<CtbFieldInfo label={t('Fixes', 'Что исправляет')} meaning={t('The number of the card whose defect this one repairs.', 'Номер карточки, чей дефект она исправляет.')} />}
            placeholder="K-012"
            value={form.fixes}
            onChange={(v) => {
              set('fixes', v);
              if (card === null) set('milestone', milestoneAlong(form, board, v));
            }}
          />
          <CtbTextField
            label="Pull request"
            info={
              <CtbFieldInfo
                label="Pull request"
                meaning={t('Its number on GitHub. Not needed when the card id is in the title or the branch: it is found by itself.', 'Номер на GitHub. Не нужен, если номер карточки есть в заголовке или в названии ветки: тогда он найдётся сам.')}
              />
            }
            placeholder="14, 15"
            value={form.pulls}
            onChange={(v) => set('pulls', v)}
          />
          <CtbTextField
            label={t('Million tokens', 'Млн токенов')}
            numeric
            info={
              <CtbFieldInfo
                label={t('Estimated spend', 'Оценка расхода')}
                parts={[
                  { term: t('What', 'Что'), text: t('All tokens an agent will use on the task, in millions. Most of them are cache reads.', 'Сколько токенов уйдёт на задачу у агента, всего, в миллионах. Большая часть - чтение из кэша.') },
                  { term: t('Empty', 'Пусто'), text: t('A forecast from accepted cards of the same size, when there are 3 of them.', 'Прогноз по принятым карточкам того же размера, когда их будет 3.') },
                ]}
              />
            }
            placeholder={t('by history', 'по истории')}
            value={form.estimate}
            onChange={(v) => set('estimate', v)}
          />
        </div>
      </fieldset>

      <fieldset className={styles.formGroup}>
        <legend className={styles.formHead}>
          {t('Description', 'Описание')}
          <CtbFieldInfo
            label={t('How to write it', 'Как писать')}
            placement="bottom start"
            parts={[
              { term: t('Section', 'Раздел'), text: t('**What it is.** and the text after it', '**Что это.** и дальше текст') },
              { term: t('Step', 'Шаг'), text: t('"1. do this", and under it "→ what you see"', '"1. сделать", под ним "→ что увидите"') },
              { term: t('Check mark', 'Отметка'), text: '"- [ ]"' },
              { term: t('Commit', 'Коммит'), text: t('its message in a ```commit block', 'его сообщение - блоком ```commit') },
            ]}
          />
        </legend>
        <CtbTextArea label={t('Description', 'Описание')} labelHidden rows={10} value={form.record} onChange={(v) => set('record', v)} className={styles.recordInput} />
      </fieldset>
      <button type="submit" hidden />
    </form>
  );
}
