// Questions an agent has asked about the card, and what was decided. An open one stands at the top of the card window: work waits for it.
// Nothing is chosen in advance, also not what the agent advises: the choice is the human's, not a press on "yes".
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CtbButton, CtbRadioGroup, CtbTextField } from '../design-system';
import { agentTitle } from '../domain/agents';
import { decisionsOf, openQuestions } from '../domain/board';
import type { Card, Question } from '../domain/board';
import { t } from '../i18n';
import { ForChat } from './AskAgent';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import { ago } from './pulls';
import { useLock } from './settle';
import { answerWords, hears } from './story';
import { useTyped } from './typed';
import { agentName } from './whoDid';
import styles from './Kanban.module.css';

const OWN = 'own';
/** The rest is one press away: a card may live long. */
const SHOWN = 3;

/** The answer is on the card; `words` are for the chat of the agent. A refusal is said by the button. */
type OnAnswered = (words: string, r: OperationResult) => void;

/** What is chosen and typed for a question, for the form in the card window and for the one on the page of what waits. */
export function useAnswer(card: Pick<Card, 'id'>, q: Question, onAnswered: OnAnswered) {
  const { tenant, answerQuestion, saving, can } = useKanban();
  const [own, setOwn] = useTyped(`${tenant}/${card.id}/${q.id}/${q.at}`);
  const [chosen, setChosen] = useState<string | undefined>(own === '' ? undefined : OWN);
  const [error, setError] = useState<string | null>(null);
  const answer = (chosen === undefined ? '' : chosen === OWN ? own : (q.options[Number(chosen)] ?? '')).trim();
  const ready = answer !== '' && can.write;
  return {
    ready,
    error,
    send: () =>
      void (ready && !saving && answerQuestion(card.id, q.id, answer).then((r) => {
        if (!r.ok) return setError(r.message);
        setOwn('');
        onAnswered(answerWords(tenant, card.id, answer), r);
      })),
    /** Escape closes the page or the window the form stands in: not while the person is typing. */
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && chosen === OWN && own !== '') e.stopPropagation();
    },
    fields: (
      <>
        <CtbRadioGroup
          label={q.text}
          labelHidden
          value={chosen}
          isDisabled={!can.write}
          onChange={(v) => {
            setChosen(v);
            setError(null);
          }}
          items={[
            ...q.options.map((label, i) => ({ value: String(i), label, ...(q.advice === i + 1 ? { hint: t('the agent advises this', 'это советует агент') } : {}) })),
            { value: OWN, label: t('My own answer', 'Свой ответ') },
          ]}
        />
        {chosen === OWN ? <CtbTextField autoFocus label={t('Your answer', 'Ваш ответ')} value={own} onChange={setOwn} /> : null}
      </>
    ),
  };
}

function Ask({ card, question: q, onAnswered }: { readonly card: Card; readonly question: Question; readonly onAnswered: OnAnswered }) {
  const { saving } = useKanban();
  const { ready, error, send, onKeyDown, fields } = useAnswer(card, q, onAnswered);
  return (
    <form
      className={styles.question}
      data-kanban-question={q.id}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onKeyDown={onKeyDown}
    >
      <p className={styles.questionHead}>
        <span className={styles.recordHeadMain}>{t('Your decision', 'Нужно ваше решение')}</span>
        <span className={styles.factNote}>
          {agentName(q.asked_by)} · {ago(q.at)}
        </span>
      </p>
      <p className={styles.questionText}>{q.text}</p>
      {fields}
      <div className={styles.shelfActions}>
        <CtbButton variant="primary" size="sm" type="submit" isDisabled={!ready} isPending={saving}>
          {t('Answer', 'Ответить')}
        </CtbButton>
      </div>
      {error === null ? null : (
        <p className={styles.dialogError} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** A question that was answered here. */
export interface Answered {
  readonly question: number;
  /** For the chat of the agent. */
  readonly words: string;
  /** They have been copied. */
  readonly told: boolean;
  /** When the board wrote the answer down. */
  readonly saved: string | undefined;
}

/** The questions that wait. After an answer the words for the agent stand in the place of the question, as long as the window is open. */
interface QuestionBlockProps {
  readonly card: Card;
  readonly onAnswer: (r: OperationResult) => void;
  readonly onAnswered?: (what: Answered) => void;
}
export function QuestionBlock({ card, onAnswer, onAnswered }: QuestionBlockProps) {
  const { can } = useKanban();
  const [answered, setAnswered] = useState<(Answered & { readonly by: string }) | null>(null);
  const words = useRef<HTMLElement>(null);
  const { press, lock } = useLock();
  // The form goes away with the answer: the focus goes over to what is left to do, and the second half of a double press is not meant for it.
  useEffect(() => {
    if (answered !== null) words.current?.querySelector('button')?.focus();
  }, [answered]);
  return (
    <>
      {answered === null ? null : (
        <section ref={words} {...press} key={answered.words} className={styles.returned} aria-label={t('For the chat of the agent', 'Для чата агента')} data-kanban-answered="">
          <ForChat title={t('Your answer is on the card.', 'Ответ записан в карточку.')} who={hears(answered.by, can.folder ? undefined : null)} words={answered.words} onCopied={() => onAnswered?.({ ...answered, told: true })} />
        </section>
      )}
      {openQuestions(card).map((q) => (
        <Ask
          key={q.id}
          card={card}
          question={q}
          onAnswered={(words, r) => {
            const what = { question: q.id, words, told: false, saved: r.at };
            lock();
            setAnswered({ ...what, by: q.asked_by });
            onAnswered?.(what);
            onAnswer(r);
          }}
        />
      ))}
    </>
  );
}

/** The body of the row "Decided": what was asked, what was answered and when. */
export function Decisions({ card }: { readonly card: Card }) {
  const [all, setAll] = useState(false);
  const decided = decisionsOf(card);
  const shown = all ? decided : decided.slice(0, SHOWN);
  return (
    <ul className={styles.pullList} data-kanban-decisions="">
      {shown.map((q) => (
        <li key={q.id}>
          <span className={styles.factNote}>{q.text}</span>
          <br />
          {q.answer}{' '}
          <span className={styles.factNote}>
            {formatDate((q.closed_at ?? '').slice(0, 10))}
            {q.answered_by === null ? null : ` · ${t(`as quoted by ${agentTitle(q.answered_by ?? '') || 'an agent'}`, `с ваших слов записал ${agentTitle(q.answered_by ?? '') || 'агент'}`)}`}
          </span>
        </li>
      ))}
      {decided.length > shown.length ? (
        <li>
          <CtbButton variant="quiet" size="sm" onPress={() => setAll(true)}>
            {t(`${decided.length - shown.length} more`, `Ещё ${decided.length - shown.length}`)}
          </CtbButton>
        </li>
      ) : null}
    </ul>
  );
}

/** The body of the row "Former criteria": what stood on the accepted card before somebody changed it, the newest first. */
export function FormerCriteria({ card }: { readonly card: Card }) {
  return (
    <ul className={styles.pullList} data-kanban-former="">
      {[...(card.former_criteria ?? [])].reverse().map((c, i) => (
        <li key={i}>
          {c.text} <span className={styles.factNote}>{[c.result, formatDate(c.at.slice(0, 10)), c.by].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}
