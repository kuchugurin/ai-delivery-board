// What was done twice, why, and what it has cost. A return is a card sent back to be redone: from Verify, or after it had been accepted. On top how
// many cards pass the check at once and the price of the rest; then every return with its reason. Read down the reasons: the same one twice is a rule
// nobody has written down. At the bottom where it happens more often: with which model, in which section, at which size.
import { useMemo, useState } from 'react';
import { CtbEmptyState } from '../design-system';
import { TRACKS, placeTitle } from '../domain/board';
import { formatTokens, formatUsd, formatUsdShort, reportWithin, totalTokens } from '../domain/economics';
import type { CardEconomics, EconomicsReport } from '../domain/economics';
import { ENOUGH, fateOf, insightsOf, pricesOf, redoneAfter, returnsPicture, returnsWithin, reworkOf } from '../domain/insights';
import type { ReturnsPicture, ReworkSum } from '../domain/insights';
import { count, t } from '../i18n';
import { CostsCanvas } from './CostsCanvas';
import type { Sheet, Widget } from './CostsCanvas';
import { chart } from './CostsChart';
import type { ChartCut, Metric } from './CostsChart';
import { modelFace, sectionFace } from './CostsFaces';
import type { Face } from './CostsFaces';
import { Info } from './CostsParts';
import { table } from './CostsTable';
import type { TableLine } from './CostsTable';
import { Badge, FATE, FateBadge, Read, paintOf, percent, toneOf } from './CostsTiles';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { agoWord, periodTitle } from './Period';
import type { Looked } from './Period';
import { beside, rows, under } from './layout';
import { changeSaid } from './measures';
import { bucketName, bucketShort } from './scale';
import { finds } from './view';

const cards = (n: number) => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
const returnsSaid = (n: number) => count(n, ['return', 'returns'], ['возврат', 'возврата', 'возвратов']);
const price = (n: number): string => (n < 10 ? formatUsd(n) : formatUsdShort(n));
/** What was sent back has the colour of attention, as what waits for a person has. */
const BACK = paintOf(4);

export const whatIsReturn = () => [
  { term: t('A return', 'Возврат'), text: t('A card was sent back to be redone: from Verify, or after it had been accepted.', 'Карточку отправили обратно на доработку: из Verify или уже после приёмки.') },
  { term: t('Its price', 'Его цена'), text: t('All the agents have spent on the card from the return until the next one.', 'Всё, что агенты потратили на карточку после возврата и до следующего.') },
  { term: t('For a time', 'За период'), text: t('Returns made in it, each with all it has cost since, and cards accepted or sent back for the first time.', 'Возвраты за это время, каждый со всем, что он с тех пор стоил, и карточки, которые впервые приняли или вернули.') },
  { term: t('At the first try', 'С первого раза'), text: t('The card is accepted and was never sent back. One that still waits in Verify is not counted.', 'Карточку приняли и ни разу не возвращали. Та, что ещё ждёт в Verify, не считается.') },
];

const TOP = ['clean', 'returns', 'usd', 'each', 'tokens'] as const;
type Top = (typeof TOP)[number];

/** Each number on top, of all the time or of one column. */
function said(id: Top, x: ReworkSum): string {
  if (id === 'clean') return x.decided < ENOUGH ? '-' : percent(x.clean, x.decided) || '0%';
  if (id === 'returns') return String(x.returns);
  // The work after a return is not in the ledger yet.
  if (x.tokens === 0) return '-';
  return id === 'tokens' ? formatTokens(x.tokens) : x.usd === 0 ? '-' : price(id === 'usd' ? x.usd : x.usd / x.returns);
}

export const RETURNS_SHEET = under(beside(['rework', 16], 6, ['compare', 'ways']), rows([12, [['list', 24]]], [7, [['model', 8], ['section', 8], ['size', 8]]]));

interface CostsReturnsProps {
  readonly report: EconomicsReport;
  /** `null`: all the time. */
  readonly time: Looked | null;
  readonly sheet: Sheet;
}
export function CostsReturns({ report, time, sheet }: CostsReturnsProps) {
  const { board, filter, openCardRef, saidIn } = useKanban();
  const whole = useMemo(() => (board === null ? null : returnsPicture(board)), [board]);
  // Counted from the returns and the first decisions of this time; a return keeps all that it has cost.
  const picture = useMemo(() => (whole && time ? returnsWithin(whole, time) : whole), [whole, time]);
  const sections = useMemo(() => insightsOf(report, '').sections.map((s) => s.section), [report]);
  const [at, setAt] = useState<number | null>(null);
  const [top, setTop] = useState<Top>('clean');
  if (board === null || whole === null || picture === null) return null;
  if (whole.decided === 0 && whole.list.length === 0) {
    return (
      <CtbEmptyState
        icon="undo"
        title={t('Nothing was accepted or sent back yet', 'Пока ничего не приняли и не вернули')}
        description={t(
          'A return is a card sent back from Verify to be redone. Here you will see how many cards pass at the first try, why the others came back and what that has cost.',
          'Возврат - это когда карточку из Verify отправляют обратно на доработку. Здесь будет видно, сколько карточек проходит с первого раза, почему вернулись остальные и сколько это стоило.',
        )}
      />
    );
  }

  const { step, total, buckets } = reworkOf(report, whole, undefined, time ?? undefined);
  const before = time?.was ? reworkOf(report, whole, undefined, time.was).total : null;
  const byId = new Map(report.cards.map((c) => [c.id, c]));
  const spent = (time ? reportWithin(report, time.from, time.to) : report).cards.reduce((n, c) => n + c.actual.api_usd, 0);
  const changes: Readonly<Record<Top, { readonly note?: string; readonly words: string }>> = (() => {
    const ago = agoWord(time?.id ?? '0');
    const of = (now: number, was: number) => (before === null ? { words: '' } : changeSaid(now, was, ago));
    const each = (x: ReworkSum) => (x.returns === 0 ? 0 : x.usd / x.returns);
    // Two shares are named, not divided: "20% more" of a share says nothing.
    const was = before === null || before.decided < ENOUGH ? '' : percent(before.clean, before.decided) || '0%';
    return {
      clean: was === '' ? { words: '' } : { note: t(`was ${was}`, `было ${was}`), words: t(`It was ${was} ${ago}`, `Было ${was} ${ago}`) },
      returns: of(total.returns, before?.returns ?? 0),
      usd: of(total.usd, before?.usd ?? 0),
      each: of(each(total), before === null ? 0 : each(before)),
      tokens: of(total.tokens, before?.tokens ?? 0),
    };
  })();
  const measure = top === 'tokens' ? 'tokens' : 'usd';
  const titles: Readonly<Record<Top, { readonly title: string; readonly hint: string; readonly note?: string }>> = {
    clean: {
      title: t('At the first try', 'С первого раза'),
      note: t(`${total.clean} of ${total.decided} reviewed`, `${total.clean} из ${total.decided} рассмотренных`),
      hint: t(`Accepted and never sent back: ${total.clean} of ${cards(total.decided)} that were accepted or sent back. Of fewer than ${ENOUGH} the share is not counted`, `Приняты и ни разу не возвращались: ${total.clean} из ${total.decided}, которые приняли или вернули. Если карточек меньше ${ENOUGH}, доля не считается`),
    },
    returns: { title: t('Sent back', 'Возвратов'), hint: t(`${returnsSaid(total.returns)} of ${cards(picture.cards)}`, `Всего ${returnsSaid(total.returns)}, вернулись ${cards(picture.cards)}`) },
    usd: {
      title: t('Price of rework', 'Цена переделок'),
      note: percent(total.usd, spent),
      hint: t(`Spent on cards after they had been sent back${total.usd > 0 ? `: ${percent(total.usd, spent)} of all that the cards have cost` : ''}`, `Потрачено на карточки после возврата${total.usd > 0 ? `: ${percent(total.usd, spent)} от всего расхода на карточки` : ''}`),
    },
    each: { title: t('One return', 'Один возврат'), hint: t('The price of rework divided by the returns', 'Цена переделок, делённая на число возвратов') },
    tokens: { title: t('Tokens', 'Токены'), hint: t('Tokens spent after a return', 'Токены, потраченные после возврата') },
  };
  const one = (title: string, of: (x: ReworkSum) => number, paint = BACK): ChartCut => ({ id: 'one', title: '', series: [{ id: 'one', title, paint, values: buckets.map(of) }] });
  const cut: ChartCut =
    top === 'clean'
      ? {
          id: 'decisions',
          title: '',
          series: [
            { id: 'clean', title: t('At the first try', 'С первого раза'), paint: FATE.accepted.paint, values: buckets.map((b) => b.clean) },
            { id: 'back', title: t('Were sent back', 'Возвращали'), paint: BACK, values: buckets.map((b) => b.decided - b.clean) },
          ],
        }
      : one(titles[top].title, (x) => (top === 'returns' ? x.returns : top === 'tokens' ? x.tokens : top === 'usd' ? x.usd : x.returns === 0 ? 0 : x.usd / x.returns));

  return (
    <Read.Provider value={{ at, setAt, nameOf: (n) => bucketName(step, buckets[n]?.start ?? '') }}>
      <CostsCanvas
        label={t('Rework', 'Переделки')}
        sheet={sheet}
        widgets={[
          chart({
            id: 'rework',
            title: t('Rework', 'Переделки'),
            info: <Info title={t('Rework', 'Переделки')} info={whatIsReturn()} />,
            metrics: TOP.map((id): Metric => ({
              id,
              title: titles[id].title,
              hint: [titles[id].hint, changes[id].words].filter(Boolean).join('. '),
              value: said(id, total),
              ...((note) => (note ? { note } : {}))(changes[id].note ?? titles[id].note),
              // One day has too few cards for a share.
              on: (n) => ((b) => (b === undefined ? '-' : id === 'clean' ? t(`${b.clean} of ${b.decided}`, `${b.clean} из ${b.decided}`) : said(id, b)))(buckets[n]),
            })),
            metric: top,
            onMetric: (id) => setTop(id as Top),
            span: periodTitle(time?.id ?? '0'),
            cuts: [cut],
            chosen: null,
            onCut: () => undefined,
            say: (n) => (top === 'clean' || top === 'returns' ? String(n) : top === 'tokens' ? formatTokens(n) : price(n)),
            under: (n) => bucketShort(step, buckets[n]?.start ?? ''),
          }),
          compared(report, picture),
          ways(picture, byId, measure),
          table({
            id: 'list',
            title: t('What had to be redone', 'Что переделывали'),
            head: t('Reason', 'Причина'),
            by: top === 'clean' || top === 'returns' ? 'when' : measure,
            lines: reasons(picture, byId, measure, openCardRef).filter((x) => finds(board, filter.query, saidIn)(x.card)),
            empty: picture.list.length > 0 ? t('Nothing found. Clear the search to see everything.', 'Ничего не найдено. Очистите поиск, чтобы увидеть всё.') : t('Nothing was sent back. When a card is, its reason and price appear here.', 'Возвратов не было. Когда карточку вернут, здесь появятся причина и цена.'),
            columns: [
              { id: 'when', title: t('When', 'Когда'), wide: 76, say: (n) => formatDate(new Date(n).toISOString().slice(0, 10)) },
              { id: 'usd', title: t('Price', 'Цена'), wide: 62, say: price, adds: true },
              { id: 'tokens', title: t('Tokens', 'Токены'), wide: 72, say: formatTokens, adds: true, rank: 3 },
              { id: 'nth', title: t('Which time', 'Который раз'), wide: 82, say: String, rank: 2, hint: t('Which return of this card it was', 'Какой по счёту возврат этой карточки') },
              { id: 'id', title: 'ID', wide: 48, rank: 1 },
              { id: 'card', title: t('Card', 'Карточка'), wide: 260, rank: 4 },
              { id: 'way', title: t('From and to', 'Откуда и куда'), wide: 130, rank: 5 },
            ],
          }),
          ...where(report, picture, byId, sections, measure),
        ]}
      />
    </Read.Provider>
  );
}

/** Whether a card that was sent back costs more than one that passed at once. */
function compared(report: EconomicsReport, picture: ReturnsPicture): Widget {
  const { back } = picture;
  const decided = report.cards.filter((c) => picture.decisions.has(c.id));
  const line = (id: string, title: string, paint: string, icon: 'check' | 'undo', list: readonly CardEconomics[]): TableLine => {
    const p = pricesOf(list);
    return { id, title, lead: <Badge icon={icon} paint={paint} />, values: { cards: list.length, mean: p.mean, tokens: p.tokens }, size: p.mean ?? 0, paint, hint: `${title}: ${cards(list.length)}` };
  };
  return table({
    id: 'compare',
    title: t('A card costs', 'Цена карточки'),
    head: t('Decision', 'Решение'),
    by: 'mean',
    lines: [
      line('clean', t('At the first try', 'С первого раза'), FATE.accepted.paint, 'check', decided.filter((c) => !back.has(c.id))),
      line('back', t('Sent back', 'Возвращали'), BACK, 'undo', decided.filter((c) => back.has(c.id))),
    ],
    columns: [
      { id: 'cards', title: t('Cards', 'Карточек'), wide: 62, say: String, rank: 1 },
      { id: 'mean', title: t('Average', 'Средняя'), wide: 62, say: price, hint: t(`The average price of the accepted ones, rework included. Of fewer than ${ENOUGH} it is not counted`, `Средняя цена принятых, вместе с переделками. Если их меньше ${ENOUGH}, не считается`) },
      { id: 'tokens', title: t('Tokens each', 'Токенов'), wide: 72, say: formatTokens, rank: 2, hint: t(`The average of the accepted ones. Of fewer than ${ENOUGH} it is not counted`, `В среднем на принятую. Если их меньше ${ENOUGH}, не считается`) },
    ],
  });
}

/** From where to where, and what that has cost: a return after the acceptance says that the check missed something. */
function ways(picture: ReturnsPicture, byId: ReadonlyMap<string, CardEconomics>, measure: 'usd' | 'tokens'): Widget {
  const all = new Map<string, { returns: number; usd: number; tokens: number }>();
  for (const { card, move, nth } of picture.list) {
    const way = `${placeTitle(move.from)} → ${placeTitle(move.to)}`;
    const sum = all.get(way) ?? { returns: 0, usd: 0, tokens: 0 };
    const cost = redoneAfter(byId.get(card.id), nth);
    all.set(way, { returns: sum.returns + 1, usd: sum.usd + cost.api_usd, tokens: sum.tokens + cost.tokens });
  }
  const costly = [...all.values()].some((x) => x[measure] > 0);
  return table({
    id: 'ways',
    title: t('From and to', 'Откуда и куда'),
    head: t('Way', 'Путь'),
    by: 'returns',
    lines: [...all].map(([way, x]) => ({ id: way, title: way, values: { ...x, share: x.returns / picture.list.length }, size: costly ? x[measure] : x.returns, paint: BACK, hint: `${way}: ${returnsSaid(x.returns)}` })),
    empty: t('Nothing was sent back.', 'Возвратов не было.'),
    columns: [
      { id: 'returns', title: t('Returns', 'Возвратов'), wide: 68, say: String, adds: true },
      { id: 'usd', title: t('Price', 'Цена'), wide: 62, say: price, adds: true, rank: 1 },
      { id: 'share', title: t('Share', 'Доля'), wide: 46, say: (n) => `${Math.round(n * 100)}%`, rank: 2 },
      { id: 'tokens', title: t('Tokens', 'Токены'), wide: 72, say: formatTokens, adds: true, rank: 3 },
    ],
  });
}

/** Every return, its reason first. */
const reasons = (picture: ReturnsPicture, byId: ReadonlyMap<string, CardEconomics>, measure: 'usd' | 'tokens', open: (id: string) => void) =>
  picture.list.map(({ card, move, nth }): TableLine & { readonly card: string } => {
    const cost = redoneAfter(byId.get(card.id), nth);
    const reason = move.reason || t('The reason is not written down', 'Причина не записана');
    return {
      id: `${card.id}:${nth}`,
      card: card.id,
      lead: <FateBadge fate={fateOf(byId.get(card.id)?.place ?? null)} />,
      title: reason,
      values: { when: Date.parse(move.at.slice(0, 10)), usd: cost.api_usd, tokens: cost.tokens, nth, id: card.id, card: card.title, way: `${placeTitle(move.from)} → ${placeTitle(move.to)}` },
      size: measure === 'usd' ? cost.api_usd : cost.tokens,
      paint: BACK,
      hint: [reason, card.id, card.title].join(', '),
      open: () => open(card.id),
    };
  });

/** Where it happens more often. */
function where(report: EconomicsReport, picture: ReturnsPicture, byId: ReadonlyMap<string, CardEconomics>, sections: readonly string[], measure: 'usd' | 'tokens'): Widget[] {
  const back = new Set(picture.list.map((x) => x.card.id));
  const group = (id: string, title: string, head: string, idOf: (c: CardEconomics) => string, faceOf: (id: string) => Face): Widget => {
    const all = new Map<string, Set<string>>();
    for (const card of new Set([...picture.decisions.keys(), ...back])) {
      const c = byId.get(card);
      if (c) all.set(idOf(c), (all.get(idOf(c)) ?? new Set()).add(card));
    }
    return table({
      id,
      title,
      head,
      by: 'back',
      lines: [...all].map(([of, mine]): TableLine => {
        const { title: name, lead } = faceOf(of);
        const { total } = reworkOf(report, picture, (card) => mine.has(card));
        const sent = [...mine].filter((card) => back.has(card)).length;
        return {
          id: of || 'none',
          title: name,
          lead,
          values: { cards: mine.size, back: sent, share: mine.size < ENOUGH ? null : sent / mine.size, usd: total.usd, tokens: total.tokens },
          size: measure === 'usd' ? total.usd : total.tokens,
          paint: BACK,
          hint: t(`${name}: ${sent} of ${cards(mine.size)} sent back`, `${name}: вернули ${sent} из ${mine.size}`),
        };
      }),
      columns: [
        { id: 'cards', title: t('Reviewed', 'Рассмотрено'), wide: 84, say: String, adds: true, rank: 1, hint: t('Cards that were accepted or sent back', 'Карточки, которые приняли или вернули') },
        { id: 'back', title: t('Sent back', 'Вернули'), wide: 62, say: String, adds: true },
        { id: 'share', title: t('Share', 'Доля'), wide: 46, say: (n) => `${Math.round(n * 100)}%`, rank: 2, hint: t(`Of fewer than ${ENOUGH} cards it is not counted`, `Если карточек меньше ${ENOUGH}, не считается`) },
        { id: 'usd', title: t('Rework', 'Переделка'), wide: 74, say: price, adds: true, rank: 3 },
        { id: 'tokens', title: t('Tokens', 'Токены'), wide: 72, say: formatTokens, adds: true, rank: 4 },
      ],
    });
  };
  return [
    group('model', t('Models', 'Модели'), t('Model', 'Модель'), (c) => (totalTokens(c.actual.tokens) > 0 ? (c.actual.lines[0]?.model ?? '') : ''), modelFace(report)),
    group('section', t('Sections', 'Разделы'), t('Section', 'Раздел'), (c) => c.section, sectionFace(sections)),
    group('size', t('Sizes', 'Размеры'), t('Size', 'Размер'), (c) => c.track, (id) => ({ title: TRACKS.find((x) => x.id === id)?.title ?? id, lead: null, paint: toneOf(1) })),
  ];
}
