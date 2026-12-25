// "How it works": the one-page guide from the documentation, one press away from the work.
import { useState } from 'react';
import guide from 'virtual:guide';
import { CtbIconButton } from '../design-system';
import { lang, t } from '../i18n';
import { GuideWindow } from './GuideWindow';

export function Guide() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CtbIconButton icon="help" label={t('How it works', 'Как работать')} onPress={() => setOpen(true)} data-kanban-guide="" />
      <GuideWindow markdown={guide[lang()]} more={t('More in the folder of the board: docs/wiki/en', 'Подробнее - в папке доски: docs/wiki/ru')} isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}
