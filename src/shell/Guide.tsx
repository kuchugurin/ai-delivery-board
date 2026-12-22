// "How it works": the one-page guide from the documentation, one press away from the work.
import { useState } from 'react';
import guide from 'virtual:guide';
import { CtbButton, CtbDialog, CtbIconButton } from '../design-system';
import { lang, t } from '../i18n';
import { RecordView } from '../kanban/RecordView';

export function Guide() {
  const [open, setOpen] = useState(false);
  const [title, ...body] = guide[lang()].split('\n');
  return (
    <>
      <CtbIconButton icon="help" label={t('How it works', 'Как работать')} onPress={() => setOpen(true)} data-kanban-guide="" />
      <CtbDialog
        isOpen={open}
        onOpenChange={setOpen}
        size="wide"
        title={title.replace(/^#\s*/, '')}
        footer={
          <CtbButton variant="primary" onPress={() => setOpen(false)}>
            {t('Close', 'Закрыть')}
          </CtbButton>
        }
      >
        <RecordView text={body.join('\n').trim()} />
        <p>{t('More in the folder of the board: docs/wiki/en.', 'Подробнее — в папке доски: docs/wiki/ru.')}</p>
      </CtbDialog>
    </>
  );
}
