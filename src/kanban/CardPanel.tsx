// The card window: in the middle, over a board that keeps working; it can be moved and resized. It opens in the middle every
// time, whatever has happened to the size of the browser meanwhile, and keeps the width the person gave it. Its header has the number and
// the icons, its body is the card in the order a decision is made (CardView), and at its bottom stands the decision itself (DecisionBar).

import { useEffect, useRef, useState } from 'react';
import { CtbIconButton, CtbServicePanel } from '../design-system';
import type { CtbWindowGeometry } from '../design-system';
import { ACCEPTED_STAGES } from '../domain/board';
import { t } from '../i18n';
import { mayChange } from './abilities';
import { CardForm } from './CardForm';
import { CardView } from './CardView';
import { DecisionBar, waitsForDecision } from './DecisionBar';
import { PANEL_MAX, PANEL_MIN, PANEL_WIDTH, centred, inside, widthOf } from './geometry';
import { useKanban } from './KanbanProvider';
import type { KanbanDialog } from './KanbanProvider';
import { useRefusal } from './refusal';
import { useStory } from './story';
import styles from './Kanban.module.css';

const WIDTH_KEY = 'kanban-card-width';

function storedWidth(): number {
  try {
    return widthOf(localStorage.getItem(WIDTH_KEY));
  } catch {
    return PANEL_WIDTH;
  }
}
const areaNow = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Place and size of the window. `placed` lasts until the window is closed: the next one opens in the middle again. */
function useGeometry(isOpen: boolean) {
  const [area, setArea] = useState(areaNow);
  const [width, setWidth] = useState(storedWidth);
  const [placed, setPlaced] = useState<CtbWindowGeometry | null>(null);
  if (!isOpen && placed !== null) setPlaced(null);
  // Resizing the browser, its zoom and full screen all end up here.
  useEffect(() => {
    const onResize = () => setArea(areaNow());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const geometry = placed === null ? centred(area, width) : inside(area, placed);
  const place = (next: CtbWindowGeometry) => {
    setPlaced(next);
    if (next.width === geometry.width) return;
    setWidth(next.width);
    try {
      localStorage.setItem(WIDTH_KEY, String(Math.round(next.width)));
    } catch {
      /* a convenience, not data */
    }
  };
  return { geometry, place };
}

const shownIn = (dialog: KanbanDialog): string | null => (dialog === null ? null : dialog.kind === 'create' ? 'new' : dialog.id);

/** Whether anything has been pressed since the page was loaded. The browser's own flag outlives a reload. */
let pressed = false;
for (const kind of ['pointerdown', 'keydown']) window.addEventListener(kind, () => { pressed = true; }, { capture: true, once: true });

/**
 * The keyboard goes into the window when it opens or shows something else, and back to the card when it closes. `shown` names
 * what is in the window; a field that takes the focus by itself keeps it. A page that opens with a card in its address leaves the
 * focus where the browser put it: nobody has pressed anything yet.
 */
function useFocusInWindow(shown: string | null, id: string | null) {
  const from = useRef<{ element: Element | null; id: string | null }>({ element: null, id: null });
  useEffect(() => {
    const at = document.activeElement;
    const lost = at === null || at === document.body;
    if (shown === null) {
      const { element, id: last } = from.current;
      from.current = { element: null, id: null };
      const back = element?.isConnected ? element : last === null ? null : document.querySelector(`[data-kanban-card="${CSS.escape(last)}"]`);
      if (lost && back instanceof HTMLElement) back.focus({ preventScroll: true });
      return;
    }
    const body = document.querySelector<HTMLElement>('[data-ctb="service-panel-body"]');
    const inside = body?.closest('[data-ctb-window]')?.contains(at) ?? false;
    from.current = { element: lost || inside ? from.current.element : at, id };
    if (!inside && pressed) body?.focus({ preventScroll: true });
  }, [shown, id]);
}

export function CardPanel() {
  const { tenant, dialog, openDialog, board, meta, git, claims, shelveCard, pulls, saving, can } = useKanban();
  const { geometry, place } = useGeometry(dialog !== null);
  const [editing, setEditing] = useState<string | null>(null);
  // The trash is an icon in the header; the reason form shows in the body of its own card.
  const [trashing, setTrashing] = useState<string | null>(null);
  const card = dialog?.kind === 'edit' ? (board?.cards.find((c) => c.id === dialog.id) ?? null) : null;
  const { refused, answered, forget } = useRefusal(card);
  // The menu of a card asks for the form or for the reason; the window itself was opened by the same request.
  const [asked, setAsked] = useState(dialog);
  /** A title typed on the board begins the form anew; the provider has made sure that nothing unsaved is in it. */
  const [draft, setDraft] = useState(0);
  if (asked !== dialog) {
    setAsked(dialog);
    // Another card: the form, the reason and the refusal of the last one stay with it.
    if (shownIn(asked) !== shownIn(dialog)) {
      setEditing(null);
      setTrashing(null);
      forget();
    }
    // It was about the card as it stood, and the form may change it.
    if (dialog?.kind === 'edit' && dialog.start !== undefined) forget();
    if (dialog?.kind === 'create' && dialog.fields !== undefined) setDraft((n) => n + 1);
    if (dialog?.kind === 'edit' && dialog.start === 'form') setEditing(dialog.id);
    if (dialog?.kind === 'edit' && dialog.start === 'trash') {
      setEditing(null);
      setTrashing(dialog.id);
    }
  }
  useFocusInWindow(dialog === null ? null : `${shownIn(dialog)}:${editing}:${draft}`, dialog?.kind === 'edit' ? dialog.id : null);
  const story = useStory(tenant, card, card !== null && claims[card.id] !== undefined);
  if (dialog === null || board === null) return null;
  const close = () => void openDialog(null);
  const isEditing = card !== null && editing === card.id;
  const title = dialog.kind === 'create' ? t('New card', 'Новая карточка') : `${t('Card', 'Карточка')} · ${card?.id ?? dialog.id}`;

  let body;
  if (dialog.kind === 'create') {
    body = <CardForm key={`new:${draft}`} card={null} fields={dialog.fields} board={board} onDone={close} onCancel={close} />;
  } else if (card === null) {
    body = <p className={styles.panelNote}>{t(`Card ${dialog.id} is not on the board: it was archived, trashed, deleted or changed in the file.`, `Карточки ${dialog.id} на доске нет: её убрали в архив или корзину, удалили или переписали в файле.`)}</p>;
  } else if (isEditing) {
    body = <CardForm key={card.id} card={card} board={board} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />;
  } else {
    body = (
      <CardView
        key={card.id}
        card={card}
        board={board}
        meta={meta}
        git={git}
        story={story}
        trashing={trashing === card.id}
        onTrashClose={() => setTrashing(null)}
        news={refused?.news ?? false}
        onAnswer={answered(card)}
      />
    );
  }

  return (
    <CtbServicePanel
      title={title}
      ariaLabel={t('Card window', 'Окно карточки')}
      geometry={geometry}
      minWidth={PANEL_MIN}
      maxWidth={PANEL_MAX}
      onGeometryChange={place}
      onClose={close}
      closeLabel={t('Close the card', 'Закрыть карточку')}
      footer={
        card !== null && !isEditing && (refused !== null || waitsForDecision(card, can, pulls)) ? (
          <DecisionBar key={card.id} card={card} board={board} story={story} refused={refused?.message ?? null} onAnswer={answered(card)} />
        ) : null
      }
      headActions={
        card !== null && !isEditing && mayChange(can, card) ? (
          <>
            {ACCEPTED_STAGES.includes(card.stage) ? (
              <CtbIconButton
                icon="archive"
                label={t('To the archive', 'В архив')}
                isDisabled={saving}
                onPress={() => void shelveCard(card.id, 'archive', null).then(answered(card))}
              />
            ) : null}
            <CtbIconButton icon="delete" label={t('To the trash', 'В корзину')} isDisabled={saving} onPress={() => setTrashing((t) => (t === card.id ? null : card.id))} />
            <CtbIconButton icon="edit" label={t('Edit the card', 'Править карточку')} onPress={() => {
              setTrashing(null);
              forget();
              setEditing(card.id);
            }} />
          </>
        ) : null
      }
    >
      {body}
    </CtbServicePanel>
  );
}
