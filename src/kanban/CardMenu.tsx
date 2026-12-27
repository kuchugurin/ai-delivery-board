// The menu of a card, one for the whole surface: the board and the list open the same one. Everything in it goes through the
// same rules as a drag or the card window: a closed stage says why, and the server decides.
//
// It keeps its state to itself: opening it must not draw a list of three hundred cards anew.
import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { CtbMenu } from '../design-system';
import type { CtbMenuItem } from '../design-system';
import { ACCEPTED_STAGES, STAGES, milestoneOf } from '../domain/board';
import type { Card, StageId } from '../domain/board';
import { checkAddressesOf } from '../domain/record';
import { t } from '../i18n';
import { mayChange, whyNot } from './abilities';
import { cardMenuOf, keepFocus, milestoneMenuOf } from './focus';
import { useKanban } from './KanbanProvider';
import { milestoneTitle, milestonesFor } from './view';

const MOVE = 'move:';
const INTO = 'milestone:';
const LINK = 'link:';

/** The neighbours of a card in the column on the screen. */
export interface Place {
  /** Goes before this card. */
  readonly up?: string;
  /** Goes before this card; `null` is the end of the column. */
  readonly down?: string | null;
}

export interface CardMenuHandle {
  readonly open: (card: Card, anchor: Element) => void;
  /** The addresses to check, when a card has several. */
  readonly links: (card: Card, anchor: Element) => void;
}

/** `placeOf`: only the board has an order to change. */
export const CardMenu = forwardRef<CardMenuHandle, { readonly placeOf?: (card: Card) => Place }>(function CardMenu({ placeOf }, ref) {
  const { board, openDialog, moveCard, updateCard, shelveCard, showNotice, can } = useKanban();
  const [asked, setAsked] = useState<{ id: string; anchor: Element; links: boolean } | null>(null);
  useImperativeHandle(ref, () => ({ open: (c, anchor) => setAsked({ id: c.id, anchor, links: false }), links: (c, anchor) => setAsked({ id: c.id, anchor, links: true }) }), []);
  const close = useCallback(() => setAsked(null), []);
  const card = asked === null ? undefined : board?.cards.find((c) => c.id === asked.id);

  const links = asked?.links ?? false;
  const place = card === undefined ? undefined : placeOf?.(card);

  const items = useMemo<CtbMenuItem[]>(() => {
    if (board === null || card === undefined) return [];
    if (links) return checkAddressesOf(card).map((url) => ({ id: LINK + url, label: url, icon: 'external-link', href: url }));
    if (!mayChange(can, card)) return [{ id: 'open', label: t('Open', 'Открыть'), icon: 'file-text' }];
    const stages = STAGES.filter((s) => s.id !== card.stage).map((s) => {
      const refusal = whyNot(board, card, s.id, can);
      return { id: `${MOVE}${s.id}`, label: s.title, isDisabled: refusal !== null, hint: refusal ?? undefined };
    });
    const now = milestoneOf(board, card.milestone);
    // Only the one who leads takes a card out of its milestone or puts it into another one.
    const milestones =
      now !== undefined && !can.lead
        ? []
        : [
            ...milestonesFor(board)
              .filter((m) => m !== now)
              .map((m) => ({ id: INTO + m.id, label: milestoneTitle(m) })),
            ...(now === undefined ? [] : [{ id: INTO, label: t('No milestone', 'Без точки') }]),
          ];
    return [
      { id: 'open', label: t('Open', 'Открыть'), icon: 'file-text' },
      { id: 'edit', label: t('Edit', 'Править'), icon: 'edit' },
      { id: 'move', label: t('Move to', 'Перенести в'), icon: 'route', items: stages },
      ...(milestones.length === 0 ? [] : [{ id: 'milestone', label: t('Into a milestone', 'В точку'), icon: 'calendar', items: milestones, heading: now && t(`Now: ${milestoneTitle(now)}`, `Сейчас: ${milestoneTitle(now)}`) } as const]),
      ...(place?.up === undefined ? [] : [{ id: 'up', label: t('Higher in the column', 'Выше в колонке'), icon: 'chevron-up' } as const]),
      ...(place?.down === undefined ? [] : [{ id: 'down', label: t('Lower in the column', 'Ниже в колонке'), icon: 'chevron-down' } as const]),
      ...(ACCEPTED_STAGES.includes(card.stage) ? [{ id: 'archive', label: t('To the archive', 'В архив'), icon: 'archive', separated: true } as const] : []),
      { id: 'trash', label: t('To the trash…', 'В корзину…'), icon: 'delete', separated: !ACCEPTED_STAGES.includes(card.stage) },
    ];
  }, [board, can, card, links, place?.up, place?.down]);

  const act = (id: string) => {
    // A link opens by itself.
    if (card === undefined || id.startsWith(LINK)) return;
    const report = (r: { ok: boolean; message: string | null }) => (!r.ok && r.message ? showNotice(r.message) : undefined);
    // On the timeline its milestone may be folded, and then the row of that is what is left of the card.
    const stay = (milestone: string | null | undefined) => keepFocus(cardMenuOf(card.id), milestoneMenuOf(milestone));
    const move = (stage: StageId, before: string | null) =>
      void moveCard(card.id, stage, before).then((r) => {
        report(r);
        stay(card.milestone);
      });
    const put = (milestone: string | null) =>
      void updateCard(card.id, { milestone }).then((r) => {
        report(r);
        stay(r.ok ? milestone : card.milestone);
      });
    if (id.startsWith(MOVE)) move(id.slice(MOVE.length) as StageId, null);
    else if (id.startsWith(INTO)) put(id.slice(INTO.length) || null);
    else if (id === 'up') move(card.stage, place?.up ?? null);
    else if (id === 'down') move(card.stage, place?.down ?? null);
    else if (id === 'archive') void shelveCard(card.id, 'archive', null).then(report);
    else openDialog({ kind: 'edit', id: card.id, start: id === 'edit' ? 'form' : id === 'trash' ? 'trash' : undefined });
  };

  return <CtbMenu label={card ? `${card.id}: ${card.title}` : t('Card', 'Карточка')} items={items} anchor={card ? (asked?.anchor ?? null) : null} onAction={act} onClose={close} />;
});
