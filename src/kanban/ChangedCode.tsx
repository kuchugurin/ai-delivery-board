// Other code has come into an accepted card. What was accepted, by whom and when; what GitHub says about the new code; and where to look at what has come.
// Everything under it, the criteria, the report and who checked, is about the former code, and says so.
import { acceptedAt } from '../domain/board';
import type { Card } from '../domain/board';
import type { PullRef } from '../api/client';
import { t } from '../i18n';
import { formatDate } from './KanbanCard';
import { checksWords, isLive, pullTrouble, pullWords } from './pulls';
import { Pairs, Sheet, Wide } from './Sheet';
import { deciderOf } from './story';
import type { Story } from './story';
import styles from './Kanban.module.css';

function Changes({ of: p }: { readonly of: PullRef }) {
  return (
    <a href={p.changes ?? p.look ?? p.url} target="_blank" rel="noopener noreferrer" data-kanban-changes={p.number}>
      {t('Look at the new code', 'Посмотреть новый код')}
    </a>
  );
}

export function ChangedCode({ card, changed, story }: { readonly card: Card; readonly changed: readonly PullRef[]; readonly story: Story | null }) {
  const at = acceptedAt(card);
  const by = at === null ? null : deciderOf(story?.list ?? [], at);
  const accepted = { name: t('Accepted', 'Принято'), value: [at === null ? '-' : formatDate(at.slice(0, 10)), by].filter(Boolean).join(', ') };
  // Nearly always there is one, open and into the main branch. Everything else has to be said in words.
  const [first] = changed;
  const only = changed.length === 1 && first !== undefined && isLive(first) && first.base === undefined ? first : null;
  return (
    <section className={styles.criteriaBlock} aria-label={t('What has changed', 'Что изменилось')} data-kanban-changed="">
      <h3 className={styles.criteriaHead}>
        <span className={styles.recordHeadMain}>{t('What has changed', 'Что изменилось')}</span>
        {only === null ? null : <Changes of={only} />}
      </h3>
      <Sheet label={t('What has changed', 'Что изменилось')}>
        <Pairs facts={[accepted, only === null ? null : { name: 'GitHub', value: checksWords(only) ?? t('there are no checks', 'проверок нет'), ...(only.checks === 'failed' ? { tone: 'warning' as const } : {}) }]} />
        {only !== null
          ? null
          : changed.map((p) => (
              <Wide key={p.number} name={`#${p.number}`}>
                <span data-trouble={pullTrouble({ ...p, changed: undefined }) ? '' : undefined}>{pullWords({ ...p, changed: undefined })}</span> · <Changes of={p} />
              </Wide>
            ))}
      </Sheet>
    </section>
  );
}
