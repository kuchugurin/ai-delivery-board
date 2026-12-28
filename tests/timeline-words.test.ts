// The timeline in words, in both languages.
import { afterEach, describe, expect, it } from 'vitest';
import { emptyBoard } from '../src/domain/board';
import type { Board, Card, Milestone, Timeline } from '../src/domain/board';
import type { Forecast } from '../src/domain/outlook';
import { setLangResolver } from '../src/i18n';
import { bandWords, causesOf, dayLong, dayShort, forecastWords, insteadWords, letterOf, letterOfAll, localDay, pinnedLines, shiftWords, whyWords } from '../src/kanban/timeline/words';

const today = '2026-12-27';
const speak = (l: 'en' | 'ru') => setLangResolver(() => l);
afterEach(() => speak('en'));

const said = (f: Partial<Forecast>): Forecast => ({ likely: null, safe: null, why: null, late: false, ...f });
const stop = (id: string, title: string, due: string, more: Partial<Milestone> = {}): Milestone => ({ id, title, due, created_at: '2026-11-01T10:00:00+05:00', shifts: [], ...more });
function board(milestones: Milestone[], cards: Array<[string, Card['stage']]> = [], more: Partial<Timeline> = {}): Board {
  const b = emptyBoard();
  b.timeline = { next_milestone: 9, milestones, pauses: [], ...more };
  b.cards = cards.map(([milestone, stage], i) => ({ id: `K-00${i + 1}`, stage, milestone, history: [] }) as unknown as Card);
  return b;
}

describe('days', () => {
  it('a short month has no full stop, and a far day has its year', () => {
    speak('ru');
    expect([dayShort('2027-01-18', today), dayShort('2026-11-13', today), dayLong('2027-03-18', today)]).toEqual(['18 янв', '13 нояб', '18 марта']);
    expect(dayLong('2028-03-18', today)).toBe('18 марта 2028');
    speak('en');
    expect([dayShort('2027-01-18', today), dayShort('2028-01-18', today)]).toEqual(['18 Jan', '18 Jan 2028']);
  });

  it('what was written into the file by hand in another form is shown as it is, and takes nothing away', () => {
    expect([dayLong('18.12.2026', today), dayShort('', today), localDay('18.12.2026'), localDay('18.12.2026 10:00'), localDay('')]).toEqual(['18.12.2026', '', '18.12.2026', '18.12.2026', '']);
    expect([localDay('2026-12-18'), localDay('2026-12-18T12:00:00+05:00')]).toEqual(['2026-12-18', '2026-12-18']);
  });

  it('a day that does not exist is named together with the one that was taken for it', () => {
    speak('ru');
    expect([insteadWords('2027-02-31', '2027-02-28'), insteadWords('2027-11-31', '2027-11-30')]).toEqual(['Дня 31 февраля нет, взято 28 февраля', 'Дня 31 ноября нет, взято 30 ноября']);
    speak('en');
    expect(insteadWords('2027-02-31', '2027-02-28')).toBe('There is no 31 February, so it is 28 February');
  });

  it('how far a date has moved', () => {
    speak('ru');
    expect([shiftWords('2027-01-08', '2027-01-22'), shiftWords('2027-01-08', '2027-01-09'), shiftWords('2027-01-08', '2027-01-03'), shiftWords('2027-01-08', '2027-01-08')]).toEqual([
      'на 2 недели позже',
      'на 1 день позже',
      'на 5 дней раньше',
      '',
    ]);
    speak('en');
    expect(shiftWords('2027-01-08', '2027-01-15')).toBe('1 week later');
  });
});

describe('the forecast', () => {
  const both = said({ likely: '2027-03-18', safe: '2027-04-02' });
  it('a band says from one day to another, a sentence says what they are', () => {
    speak('ru');
    expect(bandWords(both, today)).toBe('прогноз 18 мар - 2 апр');
    expect(bandWords(said({ likely: '2027-01-12', safe: '2027-01-26' }), today)).toBe('прогноз 12-26 янв');
    expect(forecastWords(both, 3, today)).toBe('По темпу: к 18 марта, с запасом - к 2 апреля.');
    speak('en');
    expect(bandWords(both, today)).toBe('forecast 18 Mar - 2 Apr');
    expect(bandWords(said({ likely: '2027-01-12', safe: '2027-01-26' }), today)).toBe('forecast 12-26 Jan');
    expect(forecastWords(both, 3, today)).toBe('At this pace: by 18 March, to be safe - by 2 April.');
  });

  it('one day when both are the same, and an open end when the safe one is too far', () => {
    speak('ru');
    expect(bandWords(said({ likely: '2027-01-05', safe: '2027-01-05' }), today)).toBe('прогноз 5 янв');
    expect(bandWords(said({ likely: '2027-02-05', why: 'far' }), today)).toBe('прогноз 5 февр или позже');
  });

  it('without a day there is no band, and the sentence says why', () => {
    speak('ru');
    for (const why of ['young', 'few', 'paused'] as const) {
      expect(bandWords(said({ why }), today)).toBe('');
      expect(forecastWords(said({ why }), 2, today)).not.toBe('');
    }
    expect(bandWords(said({ why: 'far' }), today)).toBe('');
    expect(forecastWords(said({ why: 'far' }), 40, today)).toContain('девять недель');
    expect(forecastWords(said({ why: 'nothing_open' }), 0, today)).toBe('');
    expect(bandWords(said({ why: 'handed_over' }), today)).toBe('');
    expect(forecastWords(said({ why: 'handed_over' }), 3, today)).toBe('Осталось принять: 3.');
    speak('en');
    // Whoever reads it may not be the one who accepts.
    expect(forecastWords(said({ why: 'handed_over' }), 3, today)).toBe('Left to accept: 3.');
    expect([bandWords(undefined, today), forecastWords(undefined, 1, today)]).toEqual(['', '']);
  });
});

describe('why a date moved', () => {
  const shift = (cause: string | undefined, reason?: string, day?: string) => ({ at: '2026-12-20T10:00:00+05:00', from: '2026-12-25', to: '2027-01-02', ...(cause === undefined ? {} : { cause }), ...(reason === undefined ? {} : { reason }), ...(day === undefined ? {} : { day }) });
  it('the cause and the words beside it; something else is said by its words and its day', () => {
    speak('ru');
    expect(whyWords(shift('others', 'банк подключал оплату'), today)).toBe('Ждали других: банк подключал оплату');
    expect(whyWords(shift('client'), today)).toBe('Попросил заказчик');
    expect(whyWords(shift('other', 'сломался стенд', '2026-12-19'), today)).toBe('сломался стенд (19 декабря)');
    expect(whyWords(shift(undefined), today)).toBe('');
  });
  it('nobody outside is told "something else", nor its words', () => {
    const m = stop('M-1', 'Shop', '2027-01-02', { pinned: { at: '2026-12-01T10:00:00+05:00', first: '2026-12-25', cards: 1 }, shifts: [shift('other', 'the stand broke', '2026-12-19'), shift('client'), shift('client')] });
    expect(causesOf(m)).toEqual(['the client asked']);
    expect(letterOf(board([m], [['M-1', 'build']]), m, today)).not.toMatch(/stand|else/);
  });
});

describe('a letter', () => {
  const moved = stop('M-1', 'Оплата', '2027-01-22', {
    pinned: { at: '2026-12-01T10:00:00+05:00', first: '2027-01-08', cards: 2 },
    shifts: [
      { at: '2026-11-20T10:00:00+05:00', from: '2027-01-02', to: '2027-01-08', cause: 'harder' },
      { at: '2026-12-20T10:00:00+05:00', from: '2027-01-08', to: '2027-01-22', cause: 'regulator', reason: 'Позвонить Ивану, он поможет' },
    ],
  });

  it('says what was promised, what it is now and why, and keeps the words written for our own', () => {
    speak('ru');
    const b = board([moved], [['M-1', 'release'], ['M-1', 'build']]);
    expect(letterOf(b, moved, today)).toBe('"Оплата": к 22 января. Было 8 января, причина: регулятор. Принято: 1 из 2.');
    expect(letterOf(b, moved, today)).not.toContain('Иван');
  });

  it('a milestone that never moved and has no cards is one short line', () => {
    expect(letterOf(board([]), stop('M-2', 'Shop', '2027-02-19'), today)).toBe('"Shop": by 19 February.');
  });

  it('several causes do not run together, though one of them has a comma', () => {
    speak('ru');
    const m = stop('M-1', 'Оплата', '2027-02-10', {
      pinned: { at: '2026-12-01T10:00:00+05:00', first: '2027-01-20', cards: 1 },
      shifts: (['others', 'harder'] as const).map((cause) => ({ at: '2026-12-20T10:00:00+05:00', from: '2027-01-20', to: '2027-02-10', cause })),
    });
    expect(letterOf(board([m]), m, today)).toBe('"Оплата": к 10 февраля. Было 20 января, причина: ждали других; сложнее, чем думали.');
    speak('en');
    expect(letterOf(board([m]), m, today)).toBe('"Оплата": by 10 February. It was 20 January. Reason: waited for others; harder than we thought.');
  });

  it('a day that has passed is not promised once more', () => {
    const late = stop('M-1', 'Pay', '2026-12-10');
    expect(letterOf(board([late], [['M-1', 'release'], ['M-1', 'build']]), late, today)).toBe('"Pay": was due by 10 December, not ready yet. Accepted: 1 of 2.');
    expect(letterOf(board([late]), late, today)).toBe('"Pay": was due by 10 December, not ready yet.');
    // Only the word of the human is missing, and the work is ready.
    expect(letterOf(board([late], [['M-1', 'release']]), late, today)).toBe('"Pay": was due by 10 December, all its cards are accepted.');
    expect(letterOf(board([late], [['M-1', 'release']]), late, '2026-12-10')).toBe('"Pay": by 10 December. Accepted: 1 of 1.');
    speak('ru');
    expect(letterOf(board([late], [['M-1', 'build']]), late, today)).toBe('"Pay": ждали к 10 декабря, ещё не готово. Принято: 0 из 1.');
    expect(letterOf(board([late], [['M-1', 'release']]), late, today)).toBe('"Pay": ждали к 10 декабря, все карточки приняты.');
  });

  const at = '2026-12-11T10:00:00+05:00';
  const cart = stop('M-2', 'Cart', '2026-12-11', { reached: { at, on: '2026-12-11' } });
  const plan = (more: Partial<Timeline> = {}, cards: Array<[string, Card['stage']]> = []) =>
    board(
      [
        stop('M-1', 'Old', '2026-11-01', { reached: { at, on: '2026-11-01' } }),
        cart,
        stop('M-3', 'Shop', '2027-02-19'),
        stop('M-4', 'Pay', '2027-01-08'),
        stop('M-5', 'App', '2027-03-01', { cancelled: { at, reason: 'x' } }),
      ],
      cards,
      more,
    );

  it('the whole plan: the last one reached, then those that go on', () => {
    expect(letterOfAll(plan(), today)).toBe('"Cart": done on 11 December.\n"Pay": by 8 January.\n"Shop": by 19 February.');
  });

  it('work that came back after a milestone was reached is not hidden', () => {
    const cards: Array<[string, Card['stage']]> = [['M-2', 'release'], ['M-2', 'build']];
    expect(letterOf(plan({}, cards), cart, today)).toBe('"Cart": was done on 11 December, then 1 card was sent back.');
    speak('ru');
    expect(letterOf(plan({}, cards), cart, today)).toBe('"Cart": готово 11 декабря, после этого вернули 1 карточку на доработку.');
    expect(letterOf(plan({}, [...cards, ['M-2', 'plan']]), cart, today)).toBe('"Cart": готово 11 декабря, после этого вернули 2 карточки на доработку.');
  });

  it('nobody gets dates that nobody keeps: a pause and a cancelled project are said', () => {
    const pay = stop('M-4', 'Pay', '2027-01-08');
    const paused = plan({ pauses: [{ at, from: '2026-12-15', reason: 'Our own business' }] });
    expect(letterOfAll(paused, today)).toBe('The project has been paused since 15 December, so the dates may move.\n"Cart": done on 11 December.\n"Pay": by 8 January.\n"Shop": by 19 February.');
    expect(letterOf(paused, pay, today)).toBe('"Pay": by 8 January. The project has been paused since 15 December, so the dates may move.');
    expect(letterOf(paused, cart, today)).toBe('"Cart": done on 11 December.');
    const holidays = plan({ pauses: [{ at, from: '2026-12-22', to: '2027-01-01', reason: 'Our own business' }] });
    speak('ru');
    expect(letterOf(holidays, pay, today)).toBe('"Pay": к 8 января. Проект на паузе с 22 декабря по 1 января.');
    expect(letterOf(holidays, pay, '2027-01-02')).toBe('"Pay": к 8 января.');
    const oneDay = plan({ pauses: [{ at, from: today, to: today, reason: 'Our own business' }] });
    expect(letterOf(oneDay, pay, today)).toBe('"Pay": к 8 января. Проект на паузе 27 декабря.');
    const cancelled = plan({ cancelled: { at, reason: 'Our own business' }, pauses: paused.timeline?.pauses ?? [] });
    expect([letterOfAll(cancelled, today), letterOf(cancelled, pay, today)]).toEqual(['Проект отменён.\n"Cart": готово 11 декабря.', '"Pay": отменено.']);
  });
});

describe('what has become of a date somebody counts on, for our own', () => {
  const shift = (at: string, from: string, to: string, more: Partial<Milestone['shifts'][number]> = {}) => ({ at: `${at}T10:00:00+05:00`, from, to, ...more });
  const pay = stop('M-1', 'Pay', '2027-01-22');
  const shop = stop('M-2', 'Shop', '2027-02-05', {
    pinned: { at: '2026-12-01T10:00:00+05:00', first: '2027-01-08', cards: 2 },
    shifts: [
      shift('2026-11-20', '2027-01-02', '2027-01-08'),
      shift('2026-12-20', '2027-01-08', '2027-01-22', { cause: 'regulator', reason: 'The bank answers in January', by: 'Anna' }),
      shift('2026-12-24', '2027-01-22', '2027-02-05', { cause: 'pause', reason: 'Holidays', with: 'M-1' }),
    ],
  });

  it('every move since it was pinned: when, who, how far, after which one, why; and how the work has grown', () => {
    const b = board([pay, shop]);
    expect(pinnedLines(b, shop, 5, today)).toEqual([
      '20 Dec, Anna: 2 weeks later. Regulator: The bank answers in January',
      '24 Dec: 2 weeks later along with "Pay". Pause: Holidays',
      'Cards then: 2, now: 5',
    ]);
    speak('ru');
    expect(pinnedLines(b, shop, 2, today)).toEqual(['20 дек, Anna: на 2 недели позже. Регулятор: The bank answers in January', '24 дек: на 2 недели позже вслед за "Pay". Пауза: Holidays']);
  });

  it('a move is not lost when the date was pinned and moved in different time zones', () => {
    // An hour after it was pinned, by the clock of a computer two zones to the west: as text it is the earlier one.
    const m = stop('M-1', 'Pay', '2027-01-22', {
      pinned: { at: '2026-12-20T10:00:00+05:00', first: '2027-01-08', cards: 1 },
      shifts: [
        { at: '2026-12-20T07:30:00+03:00', from: '2027-01-05', to: '2027-01-08' },
        { at: '2026-12-20T09:00:00+03:00', from: '2027-01-08', to: '2027-01-22', cause: 'others' },
      ],
    });
    expect(pinnedLines(board([m]), m, 1, today)).toEqual(['20 Dec: 2 weeks later. Waited for others']);
    expect(letterOf(board([m]), m, today)).toBe('"Pay": by 22 January. It was 8 January. Reason: waited for others.');
  });

  it('of many only the last ones, and of a milestone that is gone no name', () => {
    const many = { ...shop, shifts: Array.from({ length: 8 }, (_, i) => shift(`2026-12-1${i}`, '2027-01-08', '2027-01-09', { cause: 'others', with: 'M-7' })) };
    const lines = pinnedLines(board([many]), many, 2, today);
    expect([lines.length, lines[0], lines.at(-1)]).toEqual([6, 'Moves before these: 3', '17 Dec: 1 day later. Waited for others']);
  });

  it('nothing is told of a date nobody counts on', () => {
    expect(pinnedLines(board([pay]), pay, 9, today)).toEqual([]);
  });
});
