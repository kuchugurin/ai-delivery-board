// "How it works": the one-page guide from the documentation, one press away from the work.
import { useState } from 'react';
import guide from 'virtual:guide';
import { CtbIconButton } from '../design-system';
import { lang, t } from '../i18n';
import { GuideWindow } from './GuideWindow';

/** On GitHub: the package has no documentation in it. */
const FullGuide = () => (
  <a href={`https://github.com/kuchugurin/ai-delivery-board/blob/main/docs/wiki/${lang()}/README.md`} target="_blank" rel="noopener noreferrer">
    {t('Full guide', 'Полное руководство')}
  </a>
);

export function Guide() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CtbIconButton icon="help" label={t('How it works', 'Как работать')} onPress={() => setOpen(true)} data-kanban-guide="" />
      <GuideWindow markdown={guide[lang()]} more={<FullGuide />} isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}
