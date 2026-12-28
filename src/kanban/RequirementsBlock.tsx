// What was accepted before in this section, and whether the new work keeps it: right under the criteria of the card, because it decides about the acceptance
// too. What is broken or not checked stands open; what holds is one line. A broken one can be changed or dropped from here: the form opens in the line by the
// buttons (DecisionBar), where the person decides anyway.
import { useEffect, useState } from 'react';
import { CtbIcon } from '../design-system';
import { isAccepted } from '../domain/board';
import type { Board, Card } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import { heldRows, proofWords } from './requirements';
import type { HeldRow } from './requirements';
import styles from './Kanban.module.css';
import own from './Requirements.module.css';

const spoken = (state: HeldRow['state']): string => (state === 'holds' ? t('holds: ', 'держится: ') : state === 'broken' ? t('broken: ', 'сломано: ') : t('not checked: ', 'не проверено: '));

function Row({ row, authors, alone, saysOld, onTurn }: { readonly row: HeldRow; readonly authors: readonly string[]; readonly alone: boolean; readonly saysOld: boolean; readonly onTurn: ((act: 'change' | 'drop') => void) | null }) {
  const { answer, turned, state } = row;
  const result = answer?.result ?? (state === 'unchecked' && turned === null ? t('nobody has said anything about it', 'о нём никто ничего не сказал') : null);
  const proof = answer === null || answer.state === 'unchecked' ? null : proofWords(answer, alone, authors);
  const last = [turned === null ? null : `${turned.words}: ${turned.reason}`, saysOld && row.old ? t('before the rework', 'до переделки') : null].filter((x) => x !== null);
  return (
    <div className={`${styles.criterionView} ${own.row}`} data-failed={state === 'broken' ? '' : undefined} data-kanban-held={state}>
      <span className={own.mark} data-state={state} aria-hidden="true">
        {state === 'holds' ? <CtbIcon name="check" size="sm" /> : state === 'broken' ? <CtbIcon name="close" size="sm" /> : null}
      </span>
      <span className={own.words}>
        <span className={styles.srOnly}>{spoken(state)}</span>
        {row.text}
      </span>
      {onTurn === null ? null : (
        <span className={own.links}>
          <button type="button" className={own.link} onClick={() => onTurn('change')} data-kanban-turn="change">
            {t('Change', 'Изменить')}
          </button>
          <button type="button" className={own.link} onClick={() => onTurn('drop')} data-kanban-turn="drop">
            {t('Drop', 'Снять')}
          </button>
        </span>
      )}
      <p className={`${styles.criterionNote} ${own.note}`}>
        {result}
        {proof === null ? null : (
          <>
            {result === null ? null : ' · '}
            {answer?.test === undefined ? proof : <strong>{proof}</strong>}
          </>
        )}
        {last.length === 0 ? null : `${result === null && proof === null ? '' : ' · '}${last.join(' · ')}`}
      </p>
    </div>
  );
}

export function RequirementsBlock({ card, board, authors, former }: { readonly card: Card; readonly board: Board; readonly authors: readonly string[]; readonly former: boolean }) {
  const { can, askTurn } = useKanban();
  const [unfolded, setUnfolded] = useState(false);
  // The form belongs to this window: closed with it, it does not wait in the next one.
  useEffect(() => () => askTurn(null), [askTurn]);
  const accepted = isAccepted(card.stage);
  const rows = heldRows(board, card, accepted, can.folder);
  // Before the first word about them they only repeat what the agent is told anyway.
  if (rows.length === 0 || (!accepted && card.stage !== 'verify' && rows.every((r) => r.answer === null))) return null;
  const allOld = card.stage !== 'verify' && !accepted && rows.some((r) => r.old) && rows.every((r) => r.old || r.answer === null);
  const [broken, open, held] = (['broken', 'unchecked', 'holds'] as const).map((state) => rows.filter((r) => r.state === state));
  // What a human has set aside is told, and not counted: it is not asked for any more.
  const asked = accepted ? rows.filter((r) => r.state !== 'broken').length : rows.length;
  const row = (r: HeldRow) => (
    <Row
      key={r.key}
      row={r}
      authors={accepted ? [] : authors}
      alone={can.folder}
      saysOld={!allOld}
      onTurn={r.state === 'broken' && r.requirement !== null && card.stage === 'verify' && can.write && can.lead ? (act) => askTurn({ id: r.key, do: act, card: card.id }) : null}
    />
  );
  return (
    <section
      className={styles.criteriaBlock}
      aria-label={t('What was accepted before', 'Принятое раньше')}
      data-complete={!allOld && !former && held.length === asked ? '' : undefined}
      data-broken={!allOld && !accepted && broken.length > 0 ? '' : undefined}
      data-kanban-requirements={card.id}
    >
      <h3 className={styles.criteriaHead}>
        <span className={styles.recordHeadMain}>
          {former ? t('What was accepted before, checked before the new code', 'Прежнее, проверено до нового кода') : allOld ? t('What was accepted before, checked before the rework', 'Прежнее, проверено до переделки') : t('What was accepted before holds', 'Прежнее держится')}
        </span>
        <span className={styles.criteriaCount}>{t(`${held.length} of ${asked}`, `${held.length} из ${asked}`)}</span>
      </h3>
      <div className={styles.criteriaList}>
        {[...broken, ...open].map(row)}
        {held.length === 0 ? null : (
          <button type="button" className={`${own.link} ${own.fold}`} aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)} data-kanban-held-fold="">
            {unfolded ? t('Fold', 'Свернуть') : t(`Holds: ${held.length}`, `Держится: ${held.length}`)}
          </button>
        )}
        {unfolded ? held.map(row) : null}
      </div>
    </section>
  );
}
