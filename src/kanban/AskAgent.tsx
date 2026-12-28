// Words for the chat of an agent, with a button that copies them. The board does not start agents: a human pastes the request where
// the agent already works, and it runs there, with its own model and its own billing.
import { useState } from 'react';
import { CtbButton, CtbIcon } from '../design-system';
import { t } from '../i18n';
import styles from './Kanban.module.css';

export function useCopy(words: string, onCopied?: () => void) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  return { copied, copy: () => void navigator.clipboard.writeText(words).then(() => (setCopied('yes'), onCopied?.()), () => setCopied('failed')) };
}

interface ForChatProps {
  /** What has been decided. */
  readonly title: string;
  /** Who does not know it yet, and who can tell them. */
  readonly who: string;
  readonly words: string;
  readonly onCopied?: () => void;
}

/** A decision nobody but the human knows of: the board does not wake agents. The words for the chat are ready. */
export function ForChat({ title, who, words, onCopied }: ForChatProps) {
  const { copied, copy } = useCopy(words, onCopied);
  return (
    <>
      <p className={styles.decisionSaid}>
        <strong>{title}</strong> {who}
      </p>
      <p className={styles.returnedWords}>{words}</p>
      <CtbButton variant="primary" size="sm" onPress={copy} data-kanban-copy="">
        <CtbIcon name={copied === 'yes' ? 'check' : 'copy'} size="sm" />
        {copied === 'yes' ? t('Copied', 'Скопировано') : t('Copy for the chat', 'Скопировать для чата')}
      </CtbButton>
      {copied === 'failed' ? (
        <p className={styles.dialogError} role="alert">
          {t('Not copied: select the words and copy them by hand.', 'Не скопировалось: выделите текст и скопируйте сами.')}
        </p>
      ) : null}
    </>
  );
}

/** The request to look at the work of another agent. Its words are seen only when they have to be copied by hand. */
export function AskAnother({ words }: { readonly words: string }) {
  const { copied, copy } = useCopy(words);
  return (
    <>
      <CtbButton variant="quiet" size="sm" onPress={copy} data-kanban-ask="">
        {copied === 'yes' ? t('Copied: paste it into its chat', 'Скопировано: вставьте в его чат') : t('Ask another agent', 'Попросить другого агента')}
      </CtbButton>
      {copied === 'failed' ? (
        <span role="alert">
          {t('Not copied, copy it by hand:', 'Не скопировалось, скопируйте сами:')} {words}
        </span>
      ) : null}
    </>
  );
}
