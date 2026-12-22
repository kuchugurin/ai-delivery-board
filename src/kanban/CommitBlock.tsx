// The commit of an accepted card: committed (hash, on GitHub or not), ready (subject and staged files), or why it is not.
// The button commits exactly what the panel has shown; if that changed, the server refuses and the panel reads it again.
import { useState } from 'react';
import { CtbButton } from '../design-system';
import type { CommitState } from '../api/client';
import { t } from '../i18n';
import { pluralFiles } from '../shell/plural';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

const notCommitted = (kind: 'ready' | 'none') => (kind === 'ready' ? t('prepared by the agent', 'подготовил агент') : t('not prepared', 'не подготовлен'));

export function CommitBlock({ id, commit }: { readonly id: string; readonly commit: CommitState }) {
  const { commitCard, saving, claims } = useKanban();
  // The index of git is one for the folder: another agent may have put its files there too.
  const others = Object.keys(claims).filter((other) => other !== id);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const where =
    commit.kind === 'done' ? `${commit.short} · ${commit.pushed ? t('on GitHub', 'на GitHub') : t('not pushed', 'не отправлен')}` : notCommitted(commit.kind);
  return (
    <section className={styles.commit} data-kanban-commit={commit.kind} aria-label={t('Commit', 'Коммит')}>
      <h3 className={styles.recordHead}>
        <span className={styles.recordHeadMain}>{t('Commit', 'Коммит')}</span>
        <span className={styles.recordWhere}> · {where}</span>
      </h3>
      <p className={styles.recordPara}>{commit.kind === 'none' ? commit.reason : commit.subject}</p>
      {commit.kind === 'ready' ? (
        <>
          <p className={styles.recordPara}>{pluralFiles(commit.files.length)}:</p>
          <ul className={styles.commitFiles}>
            {commit.files.map((file) => (
              <li key={file}>
                <code className={styles.recordCode}>{file}</code>
              </li>
            ))}
          </ul>
          {others.length > 0 ? (
            <p className={styles.recordPara} data-kanban-commit-others="">
              {t(`Agents are also working on ${others.join(', ')}. Check that no files of theirs are in the list.`, `Сейчас агенты работают ещё и над ${others.join(', ')}. Проверьте, что их файлов в списке нет.`)}
            </p>
          ) : null}
        </>
      ) : null}
      {commit.kind === 'done' ? null : (
        <div className={styles.commitActions}>
          <CtbButton
            variant="secondary"
            size="sm"
            isDisabled={commit.kind !== 'ready' || saving}
            data-kanban-commit-button=""
            onPress={() => {
              void commitCard(id).then((r) => setSaid(r.ok ? { ok: true, text: r.said ?? t('Committed.', 'Закоммичено.') } : { ok: false, text: r.message ?? '' }));
            }}
          >
            {t('Commit', 'Закоммитить')}
          </CtbButton>
          <span className={styles.recordWhere}>{t('The commit stays with you; "Push" sends it to GitHub.', 'Коммит остаётся у вас; на GitHub его уносит «Отправить».')}</span>
        </div>
      )}
      {said === null ? null : (
        <p className={said.ok ? styles.panelNote : styles.dialogError} role={said.ok ? 'status' : 'alert'}>
          {said.text}
        </p>
      )}
    </section>
  );
}
