// Push: what will go to GitHub, with card titles, and one button. A push cannot be taken back, so the dialog says it
// before the button is pressed, not after.
import { useState } from 'react';
import { CtbButton, CtbDialog } from '../design-system';
import { t } from '../i18n';
import { pluralCommits } from '../shell/plural';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

const when = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)} ${iso.slice(11, 16)}`;

export function PushDialog() {
  const { git, openShelfView, push, saving } = useKanban();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  if (git === null) return null;
  const n = git.ahead.length;
  const description =
    git.problem ??
    (n === 0
      ? t('Everything is already on GitHub.', 'Всё уже на GitHub.')
      : t(
          `To GitHub, branch ${git.branch}: ${pluralCommits(n)}. A push cannot be taken back: the commits become visible in the repository.`,
          `На GitHub, ветка ${git.branch}: ${pluralCommits(n)}. Отправленное назад не забирается - коммиты станут видны в репозитории.`,
        ));
  const close = () => openShelfView(null);

  return (
    <CtbDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`${t('Push', 'Отправить')} · ${n}`}
      description={description}
      footer={
        said?.ok ? (
          // Once pushed, one button is left and it has the focus: a disabled Push button would drop the focus, and Esc
          // would stop closing the dialog.
          <CtbButton key="close" variant="secondary" autoFocus onPress={close}>
            {t('Close', 'Закрыть')}
          </CtbButton>
        ) : (
        <>
          <CtbButton
            variant="primary"
            isDisabled={git.problem !== null || n === 0 || saving}
            isLoading={saving}
            data-kanban-push=""
            onPress={() => void push().then((r) => setSaid(r.ok ? { ok: true, text: r.said ?? t('Pushed.', 'Отправлено.') } : { ok: false, text: r.message ?? '' }))}
          >
            {t('Push', 'Отправить')}
          </CtbButton>
          <CtbButton variant="quiet" onPress={close}>
            {t('Cancel', 'Отмена')}
          </CtbButton>
        </>
        )
      }
    >
      {n > 0 ? (
        <ul className={styles.pushList}>
          {git.ahead.map((c) => (
            <li key={c.hash} className={styles.pushRow}>
              <span>{c.title ?? c.subject}</span>
              <span className={styles.shelfMeta}>
                {c.card ? <span className={styles.cardNumber}>{c.card}</span> : null}
                {c.card ? ' · ' : ''}{t('commit', 'коммит')} {c.short} · {when(c.when)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {said ? (
        <p className={said.ok ? styles.panelNote : styles.dialogError} role={said.ok ? 'status' : 'alert'}>
          {said.text}
        </p>
      ) : null}
    </CtbDialog>
  );
}
