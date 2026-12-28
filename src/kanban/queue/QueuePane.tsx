// The right side of the page "Waiting for you": the card with the decision under it, a question of an agent with the answer under it, or a milestone. It
// stands inside the board of its project, so the same rules, refusals and confirmations are at work as in the card window. Once decided, it says what to
// tell the agent.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbErrorState, CtbIcon, CtbLoadingState } from '../../design-system';
import { openQuestions } from '../../domain/board';
import type { Card, Question } from '../../domain/board';
import type { WaitingLine } from '../../domain/waiting';
import { t } from '../../i18n';
import { useCopy } from '../AskAgent';
import { CardView } from '../CardView';
import { DecisionBar, waitsForDecision } from '../DecisionBar';
import { useKanban } from '../KanbanProvider';
import { useAnswer } from '../QuestionBlock';
import type { Answered } from '../QuestionBlock';
import { useRefusal } from '../refusal';
import { useSettle } from '../settle';
import { hears, useStory } from '../story';
import { agentName } from '../whoDid';
import { holds } from './lines';
import type { Decided } from './lines';
import card_ from '../Kanban.module.css';
import styles from './Queue.module.css';

/** What the page needs to know of a decision: which one, what is to be said to the agent about it, and when the board wrote it down. */
export type OnDecided = (what: Decided['what'], words: string | null, saved?: string) => void;

interface QueuePaneProps {
  readonly line: WaitingLine;
  /** It was decided on this page. */
  readonly decided: Decided | null;
  /** It does not wait any more, and it was not decided here. */
  readonly gone: boolean;
  /** Nothing else waits. */
  readonly last: boolean;
  readonly onDecided: OnDecided;
  /** A question was answered inside its card, which waits for a decision itself. */
  readonly onAnsweredInside: (what: Answered) => void;
  /** The board says something else about this line than the list does. */
  readonly onDiffer?: () => void;
  readonly onTold: () => void;
  readonly onNext: () => void;
  readonly onOpen: () => void;
}

/** What is read scrolls, and the answer stands under it: on a phone it is under the thumb. */
function Frame({ title, footer, children }: { readonly title?: string; readonly footer?: ReactNode; readonly children: ReactNode }) {
  // The card takes the place of the words "reading the card", and the focus that stood there goes over to it.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) (body.current?.querySelector<HTMLElement>('[data-queue-title]') ?? body.current)?.focus({ preventScroll: true });
  }, []);
  const settle = useSettle();
  return (
    <>
      <div ref={body} className={styles.paneBody} tabIndex={-1} data-queue-title={title === undefined ? '' : undefined} {...settle}>
        {title === undefined ? null : (
          <h2 className={card_.viewTitle} tabIndex={-1} data-queue-title="">
            {title}
          </h2>
        )}
        {children}
      </div>
      {footer ? (
        <footer className={styles.paneFoot} {...settle}>
          {footer}
        </footer>
      ) : null}
    </>
  );
}

const Next = ({ onNext }: { readonly onNext: () => void }) => (
  <CtbButton variant="secondary" size="sm" onPress={onNext} data-queue-next="">
    {t('Next', 'Дальше')}
  </CtbButton>
);

/** How long the list and the board are given to come to one word. */
const AGREE_MS = 5000;
/** The pull requests come after the board, and by themselves. */
const COME_MS = 1000;
/** They are read each by its own clock. When they differ about the open line, both are read again before anything is said about it. `wait`: not at once. */
function useSecondLook(differ: boolean, wait: boolean, readBoth: () => void): boolean {
  const [over, setOver] = useState(false);
  const read = useRef({ readBoth, wait });
  read.current = { readBoth, wait };
  useEffect(() => {
    if (!differ) return undefined;
    const again = window.setTimeout(() => read.current.readBoth(), read.current.wait ? COME_MS : 0);
    const timer = window.setTimeout(() => setOver(true), AGREE_MS);
    return () => {
      window.clearTimeout(again);
      window.clearTimeout(timer);
      setOver(false);
    };
  }, [differ]);
  return differ && !over;
}

export function QueuePane(props: QueuePaneProps) {
  const { line, last, onNext, onOpen, onDiffer } = props;
  const { board, can, pulls, status, loadError, reload } = useKanban();
  const card = board?.cards.find((c) => c.id === line.id);
  // It was sent back or answered here, and then the card went on in another place: it is as if nothing had been decided here.
  const past = board !== null && props.decided?.saved !== undefined && !holds(props.decided, card);
  const [decided, gone] = past ? [null, true] : [props.decided, props.gone];
  const question = card === undefined || line.question === null ? undefined : openQuestions(card).find((q) => q.id === line.question);
  // Whether it waits by what the board knows. A milestone is looked at on the timeline and not here.
  const waits = line.waits === 'milestone' ? !gone : line.question === null ? card !== undefined && waitsForDecision(card, can, pulls) : question !== undefined;
  const looking = useSecondLook(board !== null && decided === null && waits === gone, line.waits === 'code' && pulls === null, () => {
    reload();
    onDiffer?.();
  });
  /** What the person is reading stays before their eyes: also when it does not wait any more, or an agent has heard of it by itself. */
  const read = useRef(false);
  if (waits) read.current = true;
  const words = useRef<string | null>(null);
  words.current = decided === null ? null : (decided.words ?? words.current);
  if (decided !== null && words.current !== null) return <Tell {...props} words={words.current} told={decided.told} />;
  if (board === null || (looking && !gone && !read.current)) {
    return (
      <Frame title={line.title}>
        {status === 'error' ? (
          <CtbErrorState
            title={t('The board did not open', 'Доска не открылась')}
            description={loadError ?? undefined}
            action={
              <CtbButton variant="secondary" onPress={reload}>
                {t('Try again', 'Повторить')}
              </CtbButton>
            }
          />
        ) : (
          <CtbLoadingState label={t('Reading the card…', 'Читаю карточку…')} />
        )}
      </Frame>
    );
  }
  const next = last ? null : <Next onNext={onNext} />;
  if (line.waits === 'milestone') {
    return (
      <Frame
        title={line.title}
        footer={
          <div className={card_.decisionButtons}>
            <CtbButton variant="primary" size="sm" onPress={onOpen}>
              {t('Open the timeline', 'Открыть сроки')}
            </CtbButton>
          </div>
        }
      >
        <p className={styles.said}>{t('All its cards are accepted. If that is all of it, mark it as reached on the timeline; if not, add what is missing.', 'Все её карточки приняты. Если это всё, отметьте на сроках, что точка пройдена; если нет, добавьте, чего не хватает.')}</p>
      </Frame>
    );
  }
  if (card === undefined || (line.question !== null && question === undefined)) {
    return (
      <Frame title={line.title} footer={next ? <div className={card_.decisionButtons}>{next}</div> : null}>
        <p className={styles.said}>
          {line.question === null
            ? t('The card is not on the board any more.', 'Этой карточки на доске больше нет.')
            : t('The question does not wait any more: it was answered, or the agent took it back.', 'Вопрос больше не ждёт: на него ответили, или агент его снял.')}
        </p>
      </Frame>
    );
  }
  if (question !== undefined) return <AskPane key={question.id} {...props} card={card} question={question} />;
  return <CardPane {...props} decided={decided} card={card} next={next} />;
}

/** The same card as in its window, and the same decision under it. */
function CardPane({ card, decided, next, onDecided, onAnsweredInside }: QueuePaneProps & { readonly card: Card; readonly next: ReactNode }) {
  const { tenant, board, meta, git, can, claims, pulls, readCard } = useKanban();
  const story = useStory(tenant, card, claims[card.id] !== undefined);
  const { refused, answered } = useRefusal(card);
  // What is accepted is what was on the screen: the board keeps in mind from when the card has been read.
  useEffect(() => {
    readCard(card.id);
    return () => readCard(null);
  }, [card.id, readCard]);
  if (board === null) return null;
  const onAnswer = answered(card);
  const waits = waitsForDecision(card, can, pulls);
  return (
    <Frame
      footer={
        waits || refused !== null ? (
          <DecisionBar card={card} board={board} story={story} refused={refused?.message ?? null} onAnswer={onAnswer} onDecided={onDecided} />
        ) : decided !== null ? null : (
          <div className={card_.decisionRow}>
            {/* Somebody else has decided, or the agent has taken its work back: the page does not know which. */}
            <p className={card_.decisionSaid}>{t('It does not wait for you any more.', 'Карточка вас больше не ждёт.')}</p>
            <div className={card_.decisionButtons}>{next}</div>
          </div>
        )
      }
    >
      <CardView apart card={card} board={board} meta={meta} git={git} story={story} trashing={false} onTrashClose={() => undefined} news={refused?.news ?? false} onAnswer={onAnswer} onAnswered={onAnsweredInside} />
    </Frame>
  );
}

/** Nothing is chosen in advance, also not what the agent advises: the choice is the person's, not a press on "yes". */
function AskPane({ line, card, question: q, onDecided }: QueuePaneProps & { readonly card: Card; readonly question: Question }) {
  const { saving } = useKanban();
  const { ready, error, send, onKeyDown, fields } = useAnswer(card, q, (words, r) => onDecided('answered', words, r.at));
  return (
    <Frame
      title={line.title}
      footer={
        <>
          <div className={card_.decisionButtons}>
            <CtbButton variant="primary" size="sm" isDisabled={!ready} isPending={saving} onPress={send} data-queue-answer="">
              {t('Answer', 'Ответить')}
            </CtbButton>
          </div>
          {error === null ? null : (
            <p className={card_.dialogError} role="alert">
              {error}
            </p>
          )}
        </>
      }
    >
      <form
        className={card_.criteriaBlock}
        data-kanban-question={q.id}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        onKeyDown={onKeyDown}
      >
        <h3 className={styles.about}>
          {card.title} <span>{agentName(q.asked_by)}</span>
        </h3>
        {fields}
      </form>
    </Frame>
  );
}

/** After a return and after an answer: nobody but the person knows about it yet. */
function Tell({ line, words, told, last, decided, onTold, onNext }: QueuePaneProps & { readonly words: string; readonly told: boolean }) {
  const { copied, copy } = useCopy(words, onTold);
  return (
    <Frame
      title={line.title}
      footer={
        <>
          <div className={card_.decisionButtons}>
            {/* The buttons that were pressed are gone, and this is what is left to do. */}
            <CtbButton autoFocus variant={told ? 'secondary' : 'primary'} size="sm" onPress={copy} data-kanban-copy="">
              <CtbIcon name={copied === 'yes' ? 'check' : 'copy'} size="sm" />
              {copied === 'yes' ? t('Copied', 'Скопировано') : t('Copy for the chat', 'Скопировать для чата')}
            </CtbButton>
            {last ? null : <Next onNext={onNext} />}
          </div>
          {copied === 'failed' ? (
            <p className={card_.dialogError} role="alert">
              {t('Not copied: select the words and copy them by hand.', 'Не скопировалось: выделите текст и скопируйте сами.')}
            </p>
          ) : null}
        </>
      }
    >
      <section className={card_.returned} data-queue-tell="">
        <p className={card_.decisionSaid}>
          <strong>{decided?.what === 'answered' ? t('Your answer is on the card.', 'Ответ записан в карточку.') : t('The card is back in work.', 'Карточка вернулась в работу.')}</strong>{' '}
          {hears(line.agent, line.yours ? undefined : line.person)}
        </p>
        <p className={card_.returnedWords}>{words}</p>
      </section>
    </Frame>
  );
}
