// "How it works": the one-page guide from the documentation, one press away from the work. A question per tab, a table per answer.
import { useState } from 'react';
import guide from 'virtual:guide';
import { CtbButton, CtbDialog, CtbIcon, CtbIconButton, CtbTabs } from '../design-system';
import type { CtbIconName } from '../design-system';
import { lang, t } from '../i18n';
import { Inline } from '../kanban/RecordView';
import { guideOf } from './guideText';
import type { GuideCell, GuideSection } from './guideText';
import styles from './Guide.module.css';

function Cell({ cell, slot }: { readonly cell: GuideCell; readonly slot: boolean }) {
  if (!slot) return <Inline text={cell.text} />;
  // One place for the icon in every row of the column, so that the words stand in one line.
  return (
    <span className={styles.withIcon}>
      <span className={styles.icon}>{cell.icon ? <CtbIcon name={cell.icon as CtbIconName} size="sm" /> : null}</span>
      <span>
        <Inline text={cell.text} />
      </span>
    </span>
  );
}

function SectionTable({ section }: { readonly section: GuideSection }) {
  const slots = section.head.map((_, i) => section.rows.some((row) => row[i]?.icon));
  return (
    <table className={styles.table} data-columns={section.head.length} data-kanban-guide-table="">
      <thead>
        <tr>
          {section.head.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {section.rows.map(([first, ...rest]) => (
          <tr key={first.text}>
            <th scope="row">
              <Cell cell={first} slot={slots[0]} />
            </th>
            {rest.map((cell, i) => (
              <td key={section.head[i + 1]}>
                <Cell cell={cell} slot={slots[i + 1]} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Guide() {
  const [open, setOpen] = useState(false);
  const { title, lead, sections } = guideOf(guide[lang()]);
  return (
    <>
      <CtbIconButton icon="help" label={t('How it works', 'Как работать')} onPress={() => setOpen(true)} data-kanban-guide="" />
      <CtbDialog
        isOpen={open}
        onOpenChange={setOpen}
        size="wide"
        title={title}
        description={lead}
        footer={
          <>
            <span className={styles.more}>{t('More in the folder of the board: docs/wiki/en', 'Подробнее — в папке доски: docs/wiki/ru')}</span>
            <CtbButton variant="primary" onPress={() => setOpen(false)}>
              {t('Close', 'Закрыть')}
            </CtbButton>
          </>
        }
      >
        <CtbTabs
          ariaLabel={title}
          className={styles.tabs}
          tabs={sections.map((s) => ({ id: s.title, label: s.title }))}
          panels={Object.fromEntries(sections.map((s) => [s.title, <SectionTable key={s.title} section={s} />]))}
        />
      </CtbDialog>
    </>
  );
}
