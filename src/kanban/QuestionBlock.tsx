// Questions an agent has asked about the card, what was decided, and what the agent decided without asking. An open one stands at the top of the card window: work waits for
// it. Nothing is chosen in advance, also not what the agent advises: the choice is the human's, not a press on "yes".
import { useState } from 'react';
import { CtbButton, CtbRadioGroup, CtbTextField } from '../design-system';
import { decisionsOf, openQuestions, ownDecisionsOf } from '../domain/board';
import type { Card, Question } from '../domain/board';
import { t } from '../i18n';
import { CopyWords } from './AskAgent';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { ago } from './pulls';
import styles from './Kanban.module.css';

const OWN = 'own';
/** The rest is one press away: a card may live long. */
const SHOWN = 3;

function Ask({ card, question: q }: { readonly card: Card; readonly question: Question }) {
  const { answerQuestion, saving, can } = useKanban();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [own, setOwn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const answer = chosen === undefined ? '' : chosen === OWN ? own : (q.options[Number(chosen)] ?? '');
  const ready = answer.trim() !== '' && !saving && can.write;
  const send = () =>
    void answerQuestion(card.id, q.id, answer).then((r) => {
      if (!r.ok) return setError(r.message);
      // The form goes away with the answer: without this the keyboard would be left outside the window.
      document.querySelector<HTMLElement>('[data-ctb="service-panel-body"]')?.focus({ preventScroll: true });
    });
  const asker = q.asked_by || t('An agent', 'Агент');
  const words = t(`${card.id} is answered`, `Есть ответ в ${card.id}`);
  return (
    <form
      className={styles.question}
      data-kanban-question={q.id}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) send();
      }}
    >
      <p className={styles.questionHead}>
        <span className={styles.recordHeadMain}>{t('Your decision', 'Нужно ваше решение')}</span>
        <span className={styles.factNote}>
          {asker} · {ago(q.at)}
        </span>
      </p>
      <p className={styles.questionText}>{q.text}</p>
      <CtbRadioGroup
        label={q.text}
        labelHidden
        value={chosen}
        isDisabled={saving || !can.write}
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
      <div className={styles.shelfActions}>
        <CtbButton variant="primary" size="sm" type="submit" isDisabled={!ready} isLoading={saving}>
          {t('Answer', 'Ответить')}
        </CtbButton>
        <span className={styles.factNote}>
          {t(`The board does not message agents. Tell yours in the chat: "${words}".`, `Доска не пишет агентам. Скажите своему в чате: "${words}".`)}
        </span>
        <CopyWords words={words} />
      </div>
      {error === null ? null : (
        <p className={styles.dialogError} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function QuestionBlock({ card }: { readonly card: Card }) {
  return openQuestions(card).map((q) => <Ask key={q.id} card={card} question={q} />);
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
            {q.answered_by === null ? null : ` · ${t(`as quoted by ${q.answered_by || 'an agent'}`, `с ваших слов записал ${q.answered_by || 'агент'}`)}`}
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

/** The body of the row "Agent decided": all of the last hand-over, since it is read before accepting; the ones before it on demand. */
export function OwnDecisions({ card }: { readonly card: Card }) {
  const [all, setAll] = useState(false);
  const [last, ...before] = ownDecisionsOf(card);
  const older = before.flatMap(({ at, list }) => list.map((text) => ({ at, text })));
  return (
    <ul className={styles.pullList} data-kanban-own-decisions="">
      {last?.list.map((text, i) => <li key={i}>{text}</li>)}
      {last?.list.length === 0 ? <li className={styles.factNote}>{t('The agent says: nothing', 'Агент говорит: ничего')}</li> : null}
      {all ? older.map(({ at, text }, i) => (
        <li key={`before-${i}`}>
          {text} <span className={styles.factNote}>{formatDate(at.slice(0, 10))}</span>
        </li>
      )) : null}
      {!all && older.length > 0 ? (
        <li>
          <CtbButton variant="quiet" size="sm" onPress={() => setAll(true)}>
            {t(`${older.length} from earlier`, `Ещё ${older.length}, раньше`)}
          </CtbButton>
        </li>
      ) : null}
    </ul>
  );
}
