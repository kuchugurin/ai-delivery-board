// What the colours and the lines of the timeline mean, in a window that lies beside the work: it is moved by its heading and hidden by a button or Esc.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CtbFloatingWindow, CtbIcon } from '../../design-system';
import type { CtbWindowGeometry } from '../../design-system';
import { t } from '../../i18n';
import styles from './Timeline.module.css';

const [WIDTH, HEIGHT, MARGIN] = [400, 850, 20];
/** In the corner where the days are the furthest: today and what is near stay in sight. All of it is read without scrolling, where the window is high enough. */
const corner = (): CtbWindowGeometry => {
  const height = Math.min(HEIGHT, window.innerHeight - 2 * MARGIN);
  return { x: Math.max(8, window.innerWidth - WIDTH - MARGIN), y: window.innerHeight - height - MARGIN, width: Math.min(WIDTH, window.innerWidth - 16), height };
};

interface Line {
  readonly look: ReactNode;
  readonly name: string;
  readonly means: string;
}
const line = (look: ReactNode, name: string, means: string): Line => ({ look, name, means });
const mark = (kind: string) => <i data-key={kind} />;

/** `across`: of all the projects, where no card is drawn. */
export function TimelineLegend({ across, onClose }: { readonly across: boolean; readonly onClose: () => void }) {
  const [place, setPlace] = useState(corner);
  const waits = line(mark('waits'), t('waits for you', 'ждёт вас'), t('An agent has handed the work over, and it is up to you', 'Агент сдал работу, решение за вами'));
  const dates = [
    line(mark('band'), t('forecast', 'прогноз'), t('When all will be accepted at your pace: from the likely day to the safe one', 'Когда всё примут при вашем темпе: от вероятного дня до надёжного')),
    line(mark('gap'), t('days to spare', 'запас до даты'), t('Between the forecast and the date', 'Дни между прогнозом и датой')),
    line(mark('late'), t('will not make it', 'не успеваем'), across ? t('Not even twice as fast', 'Не успеть и вдвое быстрее') : t('Not even twice as fast. A red card ends after its milestone', 'Не успеть и вдвое быстрее. Красная карточка кончается позже точки')),
  ];
  const parts: ReadonlyArray<{ readonly title: string; readonly lines: readonly Line[] }> = across
    ? [{ title: t('Dates and the forecast', 'Дата и прогноз'), lines: [waits, ...dates] }]
    : [
        {
          title: t('Cards', 'Карточки'),
          lines: [
            line(mark('done'), t('accepted', 'принято'), t('You have accepted the work. A green node: the milestone is reached', 'Вы приняли работу. Зелёный кружок точки - она пройдена')),
            line(mark('work'), t('with an agent', 'у агента'), t('On these days an agent worked on the card', 'В эти дни над карточкой работал агент')),
            waits,
            line(mark('idle'), t('not begun', 'не начато'), t('Nobody has taken the card yet', 'За карточку ещё не брались')),
            line(mark('laid'), t('its turn', 'раскладка'), t('When the turn of the card comes, by the order of the board and your pace. It moves by itself', 'Когда до карточки дойдёт очередь: порядок доски и ваш темп. Двигается сама')),
            line(mark('plan'), t('your plan', 'ваш план'), t('The days you have set yourself. The others stand around them, the forecast does not change', 'Дни, которые вы наметили сами. Остальные встают вокруг, прогноз не меняется')),
          ],
        },
        {
          title: t('The date and the forecast', 'Дата и прогноз'),
          lines: [
            line(mark('worked'), t('folded: in work', 'свёрнута: в работе'), t('The cards of a folded milestone have been in work since this day', 'Над карточками свёрнутой точки работают с этого дня')),
            line(mark('ahead'), t('folded: ahead', 'свёрнута: впереди'), t('When the turn of its cards comes, up to the last of them', 'Когда до её карточек дойдёт очередь, до последней из них')),
            line(mark('due'), t('the date', 'дата точки'), t('All its cards have to be ready on the left of this line', 'Все её карточки должны быть готовы левее этой линии')),
            ...dates,
            line(mark('helps'), t('what would help', 'что поможет'), t('What the forecast would be after such a step, and all that you move now', 'Каким станет прогноз после такого шага, и всё, что вы сейчас двигаете')),
            line(<CtbIcon name="pin" size="sm" />, t('pinned', 'дата закреплена'), t('Somebody counts on it: it does not move without a cause', 'На неё рассчитывают: без причины не двигается')),
            line(mark('first'), t('the first date', 'первая дата'), t('From here it has moved. Point at it to see why', 'С неё дату сдвинули. Наведите, чтобы увидеть почему')),
          ],
        },
      ];
  // Beside the page and not in it: the page scrolls under the window.
  return createPortal(
    <CtbFloatingWindow
      id="timeline-legend"
      title={t('What the colours and lines mean', 'Что значат цвета и линии')}
      geometry={place}
      minWidth={280}
      maxWidth={560}
      autoHeight
      onGeometryChange={setPlace}
      onClose={onClose}
      closeLabel={t('Hide', 'Скрыть')}
      dataCtb="timeline-legend"
    >
      <div className={styles.legend}>
        {parts.map((part) => (
          <section key={part.title} aria-label={part.title}>
            <h3>{part.title}</h3>
            <dl>
              {part.lines.map(({ look, name, means }) => (
                <div key={name}>
                  <dt>
                    <span aria-hidden="true">{look}</span>
                    {name}
                  </dt>
                  <dd>{means}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </CtbFloatingWindow>,
    document.body,
  );
}
