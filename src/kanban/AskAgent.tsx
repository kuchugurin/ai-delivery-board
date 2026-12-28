// Words for the chat of an agent, with a button that copies them. The board does not start agents: a human pastes the request where
// the agent already works, and it runs there, with its own model and its own billing.
import { useState } from 'react';
import { CtbButton, CtbIconButton } from '../design-system';
import { t } from '../i18n';

export function useCopy(words: string) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  return { copied, copy: () => void navigator.clipboard.writeText(words).then(() => setCopied('yes'), () => setCopied('failed')) };
}

/** Where the words already stand in a line of text: a small button at its end. */
export function CopyWords({ words }: { readonly words: string }) {
  const { copied, copy } = useCopy(words);
  const label = copied === 'yes' ? t('Copied', 'Скопировано') : copied === 'failed' ? t('Not copied', 'Не скопировалось') : t('Copy', 'Скопировать');
  return <CtbIconButton icon={copied === 'yes' ? 'check' : copied === 'failed' ? 'alert-triangle' : 'copy'} label={label} onPress={copy} data-kanban-copy="" />;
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
