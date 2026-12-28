// The button that takes the costs away as a file: a menu of formats, one press each. The numbers are asked for when a format is chosen.
import { useCallback, useRef, useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton, CtbMenu } from '../design-system';
import { FORMATS } from '../export/report';
import type { Format, Report } from '../export/report';
import { t } from '../i18n';
import { OnPaper } from './OnPaper';
import { Paper } from './Paper';
import { FORMAT_WORDS, saveTaken } from './formats';
import type { Taken } from './formats';

interface TakeAwayProps {
  /** `null`: there is nothing to take yet. */
  readonly get: ((format: Format) => Promise<Taken>) | null;
  /** `null`: it went well. */
  readonly onTrouble: (message: string | null) => void;
  /** Only the icon: the bar has no room for a word. */
  readonly small?: true;
}
export function TakeAway({ get, onTrouble, small }: TakeAwayProps) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState<Report | null>(null);
  const onPrinted = useCallback(() => setPaper(null), []);
  const place = useRef<HTMLSpanElement>(null);
  const take = async (format: Format) => {
    if (!get) return;
    setBusy(true);
    onTrouble(null);
    try {
      const taken = await get(format);
      if (format === 'pdf') setPaper(taken.report);
      else await saveTaken(format, taken);
    } catch (e) {
      onTrouble((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span ref={place} data-kanban-take-away="">
      {small ? (
        <CtbIconButton icon="download" label={t('Export as a file', 'Выгрузить в файл')} isDisabled={!get || busy} onPress={() => setAnchor(place.current)} />
      ) : (
        <CtbButton variant="secondary" size="sm" isDisabled={!get} isLoading={busy} onPress={() => setAnchor(place.current)}>
          <CtbIcon name="download" size="sm" />
          {t('Export', 'Выгрузить')}
        </CtbButton>
      )}
      <CtbMenu
        label={t('As what', 'В каком виде')}
        anchor={anchor}
        items={FORMATS.map((id) => ({ id, label: FORMAT_WORDS[id].title, hint: FORMAT_WORDS[id].hint(), icon: id === 'pdf' ? ('printer' as const) : id === 'xlsx' ? ('grid' as const) : id === 'csv' ? ('list' as const) : id === 'json' ? ('file-text' as const) : ('coins' as const) }))}
        onAction={(id) => void take(id as Format)}
        onClose={() => setAnchor(null)}
      />
      {paper ? (
        <OnPaper name={paper.name} onDone={onPrinted}>
          <Paper report={paper} />
        </OnPaper>
      ) : null}
    </span>
  );
}
