// Archive, trash and push. Their counts are in the tooltips; only commits that wait to be pushed show a number, because they
// ask for something. With nothing to push, or no git, the dialog says why.
import { CtbIconButton } from '../design-system';
import { t } from '../i18n';
import { useKanbanOptional } from '../kanban/KanbanProvider';
import styles from './Shell.module.css';

export function ShelfButtons() {
  const kanban = useKanbanOptional();
  if (kanban === null || kanban.board === null) return null;
  const { board, git, openShelfView, can } = kanban;
  const ahead = git?.ahead.length ?? 0;
  return (
    <span className={styles.shelfButtons} data-kanban-shelf-buttons="">
      <CtbIconButton icon="archive" label={`${t('Archive', 'Архив')}: ${board.archive.length}`} data-kanban-open-archive="" onPress={() => openShelfView('archive')} />
      <CtbIconButton icon="delete" label={`${t('Trash', 'Корзина')}: ${board.trash.length}`} data-kanban-open-trash="" onPress={() => openShelfView('trash')} />
      {can.folder ? <CtbIconButton icon="push" badge={ahead} label={`${t('Push to GitHub, commits', 'Отправить на GitHub, коммитов')}: ${ahead}`} data-kanban-open-push="" onPress={() => openShelfView('push')} /> : null}
    </span>
  );
}
