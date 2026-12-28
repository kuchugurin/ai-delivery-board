// Words for the chat of an agent, with a button that copies them. The board does not start agents: a human pastes the request where
// the agent already works, and it runs there, with its own model and its own billing.
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton } from '../design-system';
import { t } from '../i18n';
import styles from './Kanban.module.css';

function useCopy(words: string) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  return { copied, copy: () => void navigator.clipboard.writeText(words).then(() => setCopied('yes'), () => setCopied('failed')) };
}

/** Where the words already stand in a line of text: a small button at its end. */
export function CopyWords({ words }: { readonly words: string }) {
  const { copied, copy } = useCopy(words);
  const label = copied === 'yes' ? t('Copied', 'Скопировано') : copied === 'failed' ? t('Not copied', 'Не скопировалось') : t('Copy', 'Скопировать');
  return <CtbIconButton icon={copied === 'yes' ? 'check' : copied === 'failed' ? 'alert-triangle' : 'copy'} label={label} onPress={copy} data-kanban-copy="" />;
}

export function AskAgent({ lead, words }: { readonly lead: string; readonly words: string }) {
  const { copied, copy } = useCopy(words);
  return (
    <div className={styles.checkerAsk} data-kanban-ask="">
      {lead}
      <p className={styles.checkerWords}>{words}</p>
      <CtbButton variant="secondary" size="sm" onPress={copy}>
        <CtbIcon name={copied === 'yes' ? 'check' : 'copy'} size="sm" />
        {copied === 'yes' ? t('Copied', 'Скопировано') : t('Copy', 'Скопировать')}
      </CtbButton>
      {copied === 'failed' ? (
        <p className={styles.dialogError} role="alert">
          {t('Not copied: select the words and copy them by hand.', 'Не скопировалось: выделите текст и скопируйте сами.')}
        </p>
      ) : null}
    </div>
  );
}
