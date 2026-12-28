// How to check the work, at the top of the card window: the steps from the record and a button that opens the page where it can be seen. Whoever decides
// reads this first. What the agent has not written is said, because it is a reason to send the card back.
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbMenu } from '../design-system';
import { ACCEPTED_STAGES } from '../domain/board';
import type { Card } from '../domain/board';
import { beginningOf, checkAddressesOf, checkPartOf, hasWords, whereOf } from '../domain/record';
import { t } from '../i18n';
import { Inline, RecordBlocks } from './RecordView';
import styles from './Kanban.module.css';

/** About as many lines leave room for the criteria on the first screen of the window. */
const FIRST_LINES = 9;

function OpenPage({ addresses }: { readonly addresses: readonly string[] }) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [first] = addresses;
  if (first === undefined) return null;
  if (addresses.length === 1) {
    return (
      <a className={styles.openPage} href={first} target="_blank" rel="noopener noreferrer" title={first} data-kanban-open-page="">
        <CtbIcon name="external-link" size="sm" />
        {t('Open the page', 'Открыть страницу')}
      </a>
    );
  }
  return (
    <>
      <button type="button" className={styles.openPage} aria-haspopup="menu" aria-expanded={anchor !== null} onClick={(e) => setAnchor(e.currentTarget)} data-kanban-open-page="">
        <CtbIcon name="external-link" size="sm" />
        {t('Open', 'Открыть')} · {addresses.length}
        <CtbIcon name="chevron-down" size="sm" />
      </button>
      <CtbMenu
        label={t('Pages to check', 'Страницы для проверки')}
        items={addresses.map((url) => ({ id: url, label: url, href: url }))}
        anchor={anchor}
        onAction={() => undefined}
        onClose={() => setAnchor(null)}
      />
    </>
  );
}

export function HowToCheck({ card }: { readonly card: Card }) {
  const [all, setAll] = useState(false);
  const { how, rest } = checkPartOf(card.record);
  // Before the hand-over, and after the work came back, "Next" speaks of the work and not of how to check it.
  const handed = card.stage === 'verify' || ACCEPTED_STAGES.includes(card.stage);
  const addresses = checkAddressesOf(handed ? card : { record: card.record, state: '', next: '' });
  if (how.length === 0 && addresses.length === 0 && card.stage !== 'verify') return null;
  const [head, ...body] = how;
  const said = head?.kind === 'heading' ? whereOf(head) : '';
  const where = hasWords(said) ? said : null;
  const { shown, left } = all ? { shown: body, left: 0 } : beginningOf(body, FIRST_LINES);
  return (
    <section className={styles.viewSection} aria-label={t('How to check', 'Как проверить')} data-kanban-how="">
      <h3 className={`${styles.recordHead} ${styles.howHead}`}>
        <span className={styles.recordHeadMain}>{t('How to check', 'Как проверить')}</span>
        {where === null ? null : (
          <span className={styles.recordWhere}>
            {' · '}
            <Inline text={where} />
          </span>
        )}
      </h3>
      <div className={styles.howBody}>
        <div className={styles.howSteps}>
          {shown.length > 0 ? (
            <RecordBlocks blocks={shown} />
          ) : where !== null ? null : handed && card.next ? (
            // Without the section it is the line for the human that says what to do now.
            <p className={styles.panelNote}>
              <Inline text={card.next} />
            </p>
          ) : (
            <p className={styles.panelNote}>{rest.length === 0 ? t('Not written.', 'Не написано.') : t('Not written apart: the description is below.', 'Отдельно не написано: описание ниже.')}</p>
          )}
          {left === 0 ? null : (
            <CtbButton variant="quiet" size="sm" className={styles.more} onPress={() => setAll(true)}>
              {t(`${left} more`, `Ещё ${left}`)}
            </CtbButton>
          )}
        </div>
        <OpenPage addresses={addresses} />
      </div>
    </section>
  );
}
