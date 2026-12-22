// Where the board is and whether the write reached it: it is a file in the project's repository. While all is well this is
// one icon with the path in its tooltip; a dot comes when a write is going on or has failed. A click copies the full path.
import { useState } from 'react';
import { CtbIcon, CtbTooltip } from '../design-system';
import { t } from '../i18n';
import { useKanbanOptional } from '../kanban/KanbanProvider';
import styles from './Shell.module.css';

export function FileStatus() {
  const kanban = useKanbanOptional();
  const [copied, setCopied] = useState(false);
  if (kanban === null || kanban.meta === null) return null;
  const { meta, saving, status } = kanban;
  const state = saving ? 'saving' : status === 'error' ? 'error' : meta.board_exists ? 'saved' : 'none';
  const note = {
    saving: t('Writing the file…', 'Пишу в файл…'),
    error: t('The file was not read; see the message on the board.', 'Файл не прочитан — см. сообщение на доске.'),
    saved: t('Saved to the file.', 'Записано в файл.'),
    none: t('There is no file yet; the first card creates it.', 'Файла ещё нет — появится с первой карточкой.'),
  }[state];
  const copy = () => {
    void navigator.clipboard?.writeText(meta.board_file).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <CtbTooltip content={`${meta.board_file}\n${copied ? t('Path copied.', 'Путь скопирован.') : note}`} placement="bottom">
      <button type="button" className={styles.fileStatus} data-state={state} onClick={copy} aria-label={`${t('Board file', 'Файл доски')}: ${meta.board_file}. ${note}`}>
        <CtbIcon name="file-text" size="md" />
        {state === 'saved' || state === 'none' ? null : <span className={styles.fileDot} aria-hidden="true" />}
      </button>
    </CtbTooltip>
  );
}
