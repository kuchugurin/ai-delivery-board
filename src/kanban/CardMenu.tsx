// The menu of a card, one for the whole surface: the board and the list open the same one. Everything in it goes through the
// same rules as a drag or the card window: a closed stage says why, and the server decides.
//
// It keeps its state to itself: opening it must not draw a list of three hundred cards anew.
import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { CtbMenu } from '../design-system';
import type { CtbMenuItem } from '../design-system';
import { ACCEPTED_STAGES, STAGES, moveRefusal } from '../domain/board';
import type { Card, StageId } from '../domain/board';
import { checkAddressesOf } from '../domain/record';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';

const MOVE = 'move:';
const LINK = 'link:';

export interface CardMenuHandle {
  readonly open: (card: Card, anchor: Element) => void;
  /** The addresses to check, when a card has several. */
  readonly links: (card: Card, anchor: Element) => void;
}

/** After a move the card is drawn in another place, and the focus of a keyboard user is lost with the old one. */
function keepFocus(id: string, frames = 30): void {
  window.requestAnimationFrame(() => {
    // The menu closes and the card is drawn anew in their own time, so it is watched for half a second when the focus falls.
    if (document.activeElement === null || document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-kanban-card-menu="${id}"]`)?.focus();
    if (frames > 0) keepFocus(id, frames - 1);
  });
}

export const CardMenu = forwardRef<CardMenuHandle>(function CardMenu(_props, ref) {
  const { board, openDialog, moveCard, shelveCard, showNotice, gateOf } = useKanban();
  const [asked, setAsked] = useState<{ id: string; anchor: Element; links: boolean } | null>(null);
  useImperativeHandle(ref, () => ({ open: (c, anchor) => setAsked({ id: c.id, anchor, links: false }), links: (c, anchor) => setAsked({ id: c.id, anchor, links: true }) }), []);
  const close = useCallback(() => setAsked(null), []);
  const card = asked === null ? undefined : board?.cards.find((c) => c.id === asked.id);

  const links = asked?.links ?? false;

  const items = useMemo<CtbMenuItem[]>(() => {
    if (board === null || card === undefined) return [];
    if (links) return checkAddressesOf(card).map((url) => ({ id: LINK + url, label: url, icon: 'external-link', href: url }));
    const stages = STAGES.filter((s) => s.id !== card.stage).map((s) => {
      const refusal = moveRefusal(board, card, s.id, gateOf(card.id));
      return { id: `${MOVE}${s.id}`, label: s.title, isDisabled: refusal !== null, hint: refusal?.message };
    });
    return [
      { id: 'open', label: t('Open', 'Открыть'), icon: 'file-text' },
      { id: 'edit', label: t('Edit', 'Править'), icon: 'edit' },
      { id: 'move', label: t('Move to', 'Перенести в'), icon: 'route', items: stages },
      ...(ACCEPTED_STAGES.includes(card.stage) ? [{ id: 'archive', label: t('To the archive', 'В архив'), icon: 'archive', separated: true } as const] : []),
      { id: 'trash', label: t('To the trash…', 'В корзину…'), icon: 'delete', separated: !ACCEPTED_STAGES.includes(card.stage) },
    ];
  }, [board, card, gateOf, links]);

  const act = (id: string) => {
    // A link opens by itself.
    if (card === undefined || id.startsWith(LINK)) return;
    const report = (r: { ok: boolean; message: string | null }) => (!r.ok && r.message ? showNotice(r.message) : undefined);
    if (id.startsWith(MOVE)) {
      void moveCard(card.id, id.slice(MOVE.length) as StageId, null).then((r) => {
        report(r);
        keepFocus(card.id);
      });
    }
    else if (id === 'archive') void shelveCard(card.id, 'archive', null).then(report);
    else openDialog({ kind: 'edit', id: card.id, start: id === 'edit' ? 'form' : id === 'trash' ? 'trash' : undefined });
  };

  return <CtbMenu label={card ? `${card.id}: ${card.title}` : t('Card', 'Карточка')} items={items} anchor={card ? (asked?.anchor ?? null) : null} onAction={act} onClose={close} />;
});
