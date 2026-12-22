// Artifacts of a card: what the gates to Build and Release will ask for, and what is already written.
import { useState } from 'react';
import { CtbButton } from '../design-system';
import { ARTIFACTS } from '../domain/board';
import type { ArtifactState } from '../domain/board';
import type { BoardMeta } from '../api/client';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';
import trust from './Trust.module.css';

const stateWord = (s: ArtifactState) =>
  s === 'ok' ? t('ready', 'готово') : s === 'draft' ? t('draft', 'черновик') : t('missing', 'нет');

export function ArtifactsBlock({ id, artifacts }: { readonly id: string; readonly artifacts: BoardMeta['artifacts'][string] }) {
  const { tenant, createArtifacts, saving } = useKanban();
  const [error, setError] = useState<string | null>(null);
  const ready = artifacts.filter((a) => a.state === 'ok').length;
  const url = (file: string) => `/api/tenants/${encodeURIComponent(tenant)}/file?path=${encodeURIComponent(`docs/pdlc/${id}/${file}`)}`;
  return (
    <section className={styles.criteriaBlock} aria-label={t('Artifacts', 'Артефакты')} data-complete={ready === artifacts.length ? '' : undefined} data-kanban-artifacts="">
      <h3 className={styles.criteriaHead}>
        <span className={styles.recordHeadMain}>{t('Artifacts', 'Артефакты')}</span>
        <span className={styles.criteriaCount}>{t(`${ready} of ${artifacts.length}`, `${ready} из ${artifacts.length}`)}</span>
      </h3>
      <ul className={trust.artifacts}>
        {artifacts.map((a) => {
          const title = ARTIFACTS.find((x) => x.file === a.file)?.title ?? a.file;
          return (
            <li key={a.file} className={trust.artifact}>
              {a.state === 'missing' ? (
                <span>{title}</span>
              ) : (
                <a href={url(a.file)} target="_blank" rel="noopener noreferrer">
                  {title}
                </a>
              )}
              <span className={trust.state} data-state={a.state}>
                {stateWord(a.state)}
              </span>
            </li>
          );
        })}
      </ul>
      {artifacts.some((a) => a.state === 'missing') ? (
        <span>
          <CtbButton variant="secondary" size="sm" isDisabled={saving} onPress={() => void createArtifacts(id).then((r) => setError(r.message))}>
            {t('Create templates', 'Создать шаблоны')}
          </CtbButton>
        </span>
      ) : null}
      {error ? (
        <p className={styles.dialogError} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
