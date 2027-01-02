// What a card costs. On top the average and what stands behind it, by the time a human accepted the cards; beside it how many cards at which price;
// then every card with all there is to say of its cost, and the same prices by model, section and size.
import { useMemo, useState } from 'react';
import { CtbEmptyState } from '../design-system';
import { TRACKS, placeTitle } from '../domain/board';
import type { Place } from '../domain/board';
import { MIN_HISTORY, formatTokens, formatUsd, formatUsdAbout, formatUsdShort, isAccepted, reportWithin, totalTokens } from '../domain/economics';
import type { AgentProfile, CardEconomics, EconomicsReport } from '../domain/economics';
import { ABOVE, ENOUGH, acceptedIn, aheadOf, fateOf, insightsOf, isOpen, priceTimeOf, pricesOf, returnsPicture, usualOf } from '../domain/insights';
import type { Between, Prices } from '../domain/insights';
import { count, locale, t } from '../i18n';
import { CostsCanvas } from './CostsCanvas';
import type { Sheet, Widget } from './CostsCanvas';
import { chart } from './CostsChart';
import type { Metric } from './CostsChart';
import { modelFace, sectionFace } from './CostsFaces';
import type { Face } from './CostsFaces';
import { Info } from './CostsParts';
import { Spread } from './CostsSpread';
import { table } from './CostsTable';
import type { Column, TableLine } from './CostsTable';
import { FATE, FateBadge, Read, toneOf } from './CostsTiles';
import { formatDate, trackTitle, trackWords } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { agoWord, periodTitle } from './Period';
import type { Looked } from './Period';
import { rows } from './layout';
import { changeSaid } from './measures';
import { bucketName, bucketShort } from './scale';
import { finds } from './view';

const cards = (n: number) => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
/** Cheap cards are compared too, so cents are said up to ten dollars. */
const price = (n: number): string => (n < 10 ? formatUsd(n) : formatUsdShort(n));
const times = (n: number) => `x${n.toLocaleString(locale(), { maximumFractionDigits: 1 })}`;
/** The model that has done the most of it. */
const mainModel = (c: CardEconomics) => c.actual.lines[0]?.model ?? '';

const howPriced = () => [
  { term: t('For a time', 'За период'), text: t('Cards accepted in it, each at its whole price, and those worked on in it and not accepted yet.', 'Карточки, принятые за это время, каждая по полной цене, и те, над которыми работали и которые ещё не приняли.') },
  { term: t('The price', 'Цена'), text: t('All the agents have spent on the card since its start, by the price of the tokens. For work by subscription it is an estimate.', 'Всё, что агенты потратили на карточку с начала работы, по цене токенов. Для работы по подписке это оценка.') },
  { term: t('Average and median', 'Средняя и медиана'), text: t('One dear card pulls the average up and does not touch the median. When they are far apart, look at the dearest cards.', 'Одна дорогая карточка поднимает среднюю, а медиану не меняет. Если они далеко друг от друга, смотрите самые дорогие карточки.') },
  { term: t('To the usual', 'К обычной'), text: t('How many times the price differs from the usual one of the same size.', 'Во сколько раз цена отличается от обычной для карточек того же размера.') },
];

const TOP = ['mean', 'usual', 'high', 'tokens', 'cards', 'open'] as const;
type Top = (typeof TOP)[number];
type Counted = Prices & { readonly open: number };
const TITLE: Readonly<Record<Top, { readonly title: () => string; readonly hint: () => string; readonly say: (n: number) => string }>> = {
  mean: { title: () => t('Average', 'Средняя цена'), hint: () => t(`All that the accepted cards have cost, divided by their number. Of fewer than ${ENOUGH} it is not counted`, `Всё, что стоили принятые карточки, делённое на их число. Если их меньше ${ENOUGH}, не считается`), say: price },
  usual: { title: () => t('Median', 'Медиана'), hint: () => t(`Half of the accepted cards cost less, half cost more. Of fewer than ${ENOUGH} it is not counted`, `Половина принятых карточек дешевле, половина дороже. Если их меньше ${ENOUGH}, не считается`), say: price },
  high: { title: () => t('Nine of ten are under', 'Девять из десяти дешевле'), hint: () => t(`Only one card of ten cost more. Of fewer than ${ENOUGH} it is not counted`, `Дороже только одна карточка из десяти. Если их меньше ${ENOUGH}, не считается`), say: price },
  tokens: { title: () => t('Tokens for a card', 'Токенов на карточку'), hint: () => t(`The average of the accepted cards. Of fewer than ${ENOUGH} it is not counted`, `В среднем на принятую карточку. Если их меньше ${ENOUGH}, не считается`), say: formatTokens },
  cards: { title: () => t('Accepted with spend', 'Принято с расходом'), hint: () => t('Accepted cards that have spend: the prices are counted from them', 'Принятые карточки, у которых есть расход: по ним и считаются цены'), say: String },
  open: { title: () => t('Not accepted yet', 'Ещё не принято'), hint: () => t('Spent on cards that are in progress or wait for acceptance', 'Потрачено на карточки, которые в работе или ждут приёмки'), say: price },
};

function linesOf(report: EconomicsReport, agent: AgentProfile | undefined, returned: ReadonlyMap<string, number>, open: (id: string) => void): TableLine[] {
  const ahead = aheadOf(report, agent?.id ?? '');
  const usual = usualOf(report);
  const faceOf = modelFace(report);
  return report.cards
    .filter((c) => totalTokens(c.actual.tokens) > 0 || ahead.has(c.id))
    .map((c): TableLine => {
      const { api_usd: usd, unpriced } = c.actual;
      const u = usual(c);
      const again = c.redone.reduce((n, x) => n + x.api_usd, 0);
      const spent = totalTokens(c.actual.tokens) > 0;
      const face = faceOf(mainModel(c));
      return {
        id: c.id,
        lead: <FateBadge fate={fateOf(c.place)} />,
        title: c.title || t('Not on the board', 'Карточки на доске нет'),
        values: {
          id: c.id,
          usd: unpriced && usd === 0 ? t('no price', 'нет цены') : usd,
          tokens: totalTokens(c.actual.tokens),
          times: u !== null && u > 0 && usd > 0 ? usd / u : null,
          plan: c.saved?.usd?.about ?? null,
          back: returned.get(c.id) ?? null,
          again,
          ahead: ahead.get(c.id)?.api_usd ?? null,
          size: trackTitle(c.track),
          model: spent ? face.title : '',
          section: c.section,
          place: c.place === null ? t('deleted', 'удалена') : placeTitle(c.place as Place),
          when: c.accepted_at === null ? null : Date.parse(c.accepted_at.slice(0, 10)),
        },
        size: usd,
        paint: spent ? face.paint : toneOf(null),
        hint: [
          c.title,
          c.id,
          FATE[fateOf(c.place)].title(),
          u !== null && usd >= ABOVE * u ? t(`${trackTitle(c.track)} usually costs ${price(u)}`, `обычная цена размера "${trackTitle(c.track)}": ${price(u)}`) : '',
          unpriced && usd > 0 ? t('one of the models has no price: it cost more', 'у одной из моделей нет цены: на деле дороже') : '',
        ].filter(Boolean).join(', '),
        // An archived card opens in the archive; a deleted one is not anywhere.
        ...(c.place === null ? {} : { open: () => open(c.id) }),
      };
    });
}
const cardColumns = (): Column[] => [
  { id: 'id', title: 'ID', wide: 48, rank: 1 },
  { id: 'usd', title: t('Cost', 'Цена'), wide: 62, say: price, adds: true },
  { id: 'times', title: t('To the usual', 'К обычной'), wide: 72, say: times, rank: 1, hint: t('Against the usual price of the same size', 'Во сколько раз цена отличается от обычной для этого размера') },
  { id: 'tokens', title: t('Tokens', 'Токены'), wide: 72, say: formatTokens, adds: true, rank: 2 },
  { id: 'plan', title: t('Forecast', 'Прогноз'), wide: 62, say: formatUsdAbout, rank: 3, hint: t(`What the board expected when the work began. It needs ${MIN_HISTORY} accepted cards of the same size`, `Сколько доска ждала, когда работа началась. Для этого нужны ${MIN_HISTORY} принятые карточки того же размера`) },
  { id: 'back', title: t('Sent back', 'Возвраты'), wide: 66, say: String, adds: true, rank: 3, hint: t('How many times the card was sent back', 'Сколько раз карточку возвращали') },
  { id: 'again', title: t('Rework', 'Переделка'), wide: 74, say: price, adds: true, rank: 4, hint: t('The part of the price spent after the card had been sent back', 'Часть цены, которую потратили после возврата') },
  { id: 'ahead', title: t('Ahead', 'Впереди'), wide: 62, say: formatUsdAbout, adds: true, rank: 4, hint: t('What is left of the forecast', 'Сколько осталось по прогнозу') },
  { id: 'size', title: t('Size', 'Размер'), wide: 62, rank: 2, words: trackWords() },
  { id: 'model', title: t('Model', 'Модель'), wide: 128, rank: 4 },
  { id: 'section', title: t('Section', 'Раздел'), wide: 110, rank: 5 },
  { id: 'place', title: t('Where it is', 'Где она'), wide: 70, rank: 5 },
  { id: 'when', title: t('Accepted', 'Принята'), wide: 76, say: (n) => formatDate(new Date(n).toISOString().slice(0, 10)), rank: 5 },
];

/** The prices of the cards that have the same model, section or size. */
function groupsOf(list: readonly CardEconomics[], idOf: (c: CardEconomics) => string, faceOf: (id: string) => Face, returned: ReadonlyMap<string, number>, by: 'mean' | 'usual' | 'high' | 'tokens'): TableLine[] {
  const all = new Map<string, CardEconomics[]>();
  for (const c of list) all.set(idOf(c), [...(all.get(idOf(c)) ?? []), c]);
  return [...all].map(([id, mine]) => {
    const { title, lead, paint } = faceOf(id);
    const p = pricesOf(mine);
    return { id: id || 'none', lead, title, values: { ...p, back: mine.length < ENOUGH ? null : mine.filter((c) => returned.has(c.id)).length / mine.length }, size: p[by] ?? 0, paint, hint: `${title}: ${cards(mine.length)}` };
  });
}
const groupColumns = (): Column[] => [
  { id: 'cards', title: t('Cards', 'Карточек'), wide: 62, say: String, adds: true, rank: 1 },
  { id: 'mean', title: t('Average', 'В среднем'), wide: 62, say: price },
  { id: 'usual', title: t('Median', 'Медиана'), wide: 62, say: price, rank: 2, hint: TITLE.usual.hint() },
  { id: 'high', title: t('9 of 10 under', '9 из 10 до'), wide: 72, say: price, rank: 3, hint: TITLE.high.hint() },
  { id: 'back', title: t('Sent back', 'Возвраты'), wide: 66, say: (n) => `${Math.round(n * 100)}%`, rank: 4, hint: t(`Which part of the cards was sent back at least once. Of fewer than ${ENOUGH} it is not counted`, `Какую часть карточек возвращали хотя бы раз. Если их меньше ${ENOUGH}, не считается`) },
  { id: 'tokens', title: t('Tokens each', 'Токенов'), wide: 72, say: formatTokens, rank: 5, hint: TITLE.tokens.hint() },
];

export const CARDS_SHEET = rows([12, [['price', 16], ['spread', 8]]], [14, [['cards', 24]]], [7, [['model', 8], ['section', 8], ['size', 8]]]);

/** The cards a time is about: what was accepted in it, at the whole price of each, and what was worked on in it and is not accepted. */
function cardsIn(report: EconomicsReport, time: Between | null) {
  const accepted = (c: CardEconomics) => c.place !== null && isAccepted(c.place);
  if (time === null) return { done: report.cards.filter(accepted), open: report.cards.filter(isOpen).reduce((n, c) => n + c.actual.api_usd, 0), has: () => true };
  const now = reportWithin(report, time.from, time.to).cards.filter((c) => !accepted(c) && totalTokens(c.actual.tokens) > 0);
  const done = report.cards.filter((c) => accepted(c) && acceptedIn(c, time));
  const ids = new Set([...done, ...now].map((c) => c.id));
  return { done, open: now.filter(isOpen).reduce((n, c) => n + c.actual.api_usd, 0), has: (id: string) => ids.has(id) };
}

interface CostsCardsProps {
  readonly report: EconomicsReport;
  /** `null`: all the time. */
  readonly time: Looked | null;
  readonly agent: AgentProfile | undefined;
  readonly sheet: Sheet;
}
export function CostsCards({ report, time: looked, agent, sheet }: CostsCardsProps) {
  const { board, filter, openCardRef, saidIn } = useKanban();
  const [at, setAt] = useState<number | null>(null);
  const [top, setTop] = useState<Top>('mean');
  const time = useMemo(() => priceTimeOf(report, looked ?? undefined), [report, looked]);
  const mine = useMemo(() => cardsIn(report, looked), [report, looked]);
  const before = useMemo(() => (looked?.was ? pricesOf(cardsIn(report, looked.was).done) : null), [report, looked]);
  const sections = useMemo(() => insightsOf(report, '').sections.map((s) => s.section), [report]);
  const returned = useMemo(() => {
    const all = new Map<string, number>();
    for (const x of board === null ? [] : returnsPicture(board).list) all.set(x.card.id, Math.max(x.nth, all.get(x.card.id) ?? 0));
    return all;
  }, [board]);
  const found = board === null ? () => true : finds(board, filter.query, saidIn);
  const all = linesOf(report, agent, returned, openCardRef);
  if (all.length === 0) {
    return (
      <CtbEmptyState
        icon="coins"
        title={t('No spend yet', 'Расхода пока нет')}
        description={t(`A forecast appears when ${MIN_HISTORY} cards of one size with spend are accepted, or from the estimate on a card.`, `Прогноз появится, когда примут ${MIN_HISTORY} карточки одного размера с расходом, или по оценке в карточке.`)}
      />
    );
  }

  const done = mine.done.filter((c) => totalTokens(c.actual.tokens) > 0);
  const total: Counted = { ...pricesOf(done), open: mine.open };
  const say = (id: Top) => (n: number | null | undefined) => (n === null || n === undefined || (n === 0 && id !== 'cards') ? '-' : TITLE[id].say(n));
  const nobody = looked ? t('No card with spend was accepted in this time.', 'За это время не приняли ни одной карточки с расходом.') : t('No card with spend is accepted yet.', 'Ни одной карточки с расходом ещё не приняли.');
  // What waited for a person then has been accepted since: nobody can say how much it was.
  const changeOf = (id: Top) => changeSaid(total[id], before && id !== 'open' ? before[id] : null, agoWord(looked?.id ?? '0'));
  const by = top === 'cards' || top === 'open' ? 'mean' : top;
  const group = (id: string, title: string, head: string, idOf: (c: CardEconomics) => string, faceOf: (id: string) => Face): Widget =>
    table({ id, title, head, columns: groupColumns(), by, lines: groupsOf(done, idOf, faceOf, returned, by), empty: nobody });
  const sizeFace = (id: string): Face => ({ title: TRACKS.find((x) => x.id === id)?.title ?? id, lead: null, paint: toneOf(1) });
  return (
    <Read.Provider value={{ at, setAt, nameOf: (n) => bucketName(time.step, time.buckets[n]?.start ?? '') }}>
      <CostsCanvas
        label={t('What a card costs', 'Цена карточки')}
        sheet={sheet}
        widgets={[
          chart({
            id: 'price',
            title: t('What a card costs', 'Цена карточки'),
            info: <Info title={t('What a card costs', 'Цена карточки')} info={howPriced()} />,
            metrics: TOP.map((id): Metric => {
              const { note = id === 'cards' && mine.done.length > done.length ? t(`of ${mine.done.length}`, `из ${mine.done.length}`) : undefined, words } = changeOf(id);
              return { id, title: TITLE[id].title(), hint: [TITLE[id].hint(), id === 'cards' && mine.done.length > done.length ? t(`${mine.done.length} are accepted in all`, `Всего принято ${mine.done.length}`) : '', words].filter(Boolean).join('. '), value: say(id)(total[id]), ...(note ? { note } : {}), on: (n) => say(id)(time.buckets[n]?.[id]) };
            }),
            metric: top,
            onMetric: (id) => setTop(id as Top),
            span: periodTitle(looked?.id ?? '0'),
            cuts: [{ id: 'one', title: '', series: [{ id: 'one', title: TITLE[top].title(), paint: toneOf(1), values: time.buckets.map((b) => b[top] ?? 0) }] }],
            chosen: null,
            onCut: () => undefined,
            say: (n) => TITLE[top].say(n),
            under: (n) => bucketShort(time.step, time.buckets[n]?.start ?? ''),
          }),
          {
            id: 'spread',
            title: t('How many at which price', 'Сколько карточек в какую цену'),
            need: 10,
            body: (room) => <Spread prices={done.filter((c) => !c.actual.unpriced).map((c) => c.actual.api_usd)} room={room} empty={nobody} one={t('card', 'карточка')} many={cards} say={price} />,
          },
          table({
            id: 'cards',
            title: t('Cards', 'Карточки'),
            head: t('Card', 'Карточка'),
            columns: cardColumns(),
            by: top === 'tokens' ? 'tokens' : 'usd',
            lines: all.filter((x) => mine.has(x.id) && found(x.id)),
            empty: !all.some((x) => mine.has(x.id)) ? t('No work on cards in this time.', 'За это время с карточками не работали.') : t('Nothing found. Clear the search to see everything.', 'Ничего не найдено. Очистите поиск, чтобы увидеть всё.'),
          }),
          group('model', t('Models', 'Модели'), t('Model', 'Модель'), mainModel, modelFace(report)),
          group('section', t('Sections', 'Разделы'), t('Section', 'Раздел'), (c) => c.section, sectionFace(sections)),
          group('size', t('Sizes', 'Размеры'), t('Size', 'Размер'), (c) => c.track, sizeFace),
        ]}
      />
    </Read.Provider>
  );
}
