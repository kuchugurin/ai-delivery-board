// The page is built anew in the other language, so a form with unsaved text holds the switch back.
import { CtbButton } from '../design-system';
import { lang } from '../i18n';
import type { Lang } from '../i18n';
import { useKanbanOptional } from '../kanban/KanbanProvider';

export function LangButton({ onLang }: { readonly onLang: (lang: Lang) => void }) {
  const kanban = useKanbanOptional();
  const other = lang() === 'ru' ? 'en' : 'ru';
  return (
    <CtbButton
      variant="quiet"
      size="sm"
      aria-label={other === 'en' ? 'Switch to English' : 'Переключить на русский'}
      data-kanban-lang=""
      onPress={() => {
        if (kanban === null || kanban.mayLeave()) onLang(other);
      }}
    >
      {other.toUpperCase()}
    </CtbButton>
  );
}
