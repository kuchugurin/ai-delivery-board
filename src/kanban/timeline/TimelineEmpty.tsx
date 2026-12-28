// A project without a milestone: what this page is for, and the first of them made right here.
import { useState } from 'react';
import { CtbButton, CtbTextField } from '../../design-system';
import { dayPlus } from '../../domain/timeline';
import { t } from '../../i18n';
import { momentOn } from '../today';
import { DayField } from './DayFields';
import { dayTrouble, isWhole } from './dialogs';
import styles from './Timeline.module.css';

/** `make`: `null` for somebody who does not set dates here. `bring`: a plan that is in a table already. */
export function TimelineEmpty({ today, make, bring }: { readonly today: string; readonly make: ((title: string, day: string) => Promise<boolean>) | null; readonly bring: () => void }) {
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(() => dayPlus(today, 30));
  const [saving, setSaving] = useState(false);
  const trouble = dayTrouble(day, momentOn(today));
  const isReady = title.trim() !== '' && isWhole(day) && trouble === null && !saving;
  const send = async () => {
    if (!isReady || make === null) return;
    setSaving(true);
    await make(title.trim(), day);
    setSaving(false);
  };
  return (
    <section className={styles.empty} data-timeline-empty="">
      <h2>{t('What will be ready, and when?', 'Когда что будет готово?')}</h2>
      {make === null ? (
        <p>{t('Nobody has set a milestone here yet. The one who accepts work in this project can do it.', 'Контрольных точек здесь ещё нет. Их ставит тот, кто принимает в проекте работу.')}</p>
      ) : (
        <>
          <p>{t('Write a result and the day it is needed by. The board counts by your pace whether you will make it.', 'Напишите результат и день, к которому он нужен. Доска сама посчитает по вашему темпу, успеваете ли вы.')}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <CtbTextField label={t('What will be ready', 'Что будет готово')} placeholder={t('For example: first orders with delivery', 'Например: первые заказы с доставкой')} value={title} onChange={setTitle} />
            <DayField label={t('By what day', 'К какому дню')} value={day} onChange={setDay} trouble={trouble} />
            <CtbButton variant="primary" data-timeline-first="" isDisabled={!isReady} onPress={() => void send()}>
              {t('Set the milestone', 'Поставить точку')}
            </CtbButton>
          </form>
          <p>
            {t('Is there a plan in Excel already?', 'План уже есть в Excel?')}{' '}
            <button type="button" className={styles.link} onClick={bring}>
              {t('Bring it', 'Загрузите его')}
            </button>
            {t('. No dates needed? Then simply do not open this tab.', '. Даты не нужны? Просто не открывайте эту вкладку.')}
          </p>
        </>
      )}
    </section>
  );
}
