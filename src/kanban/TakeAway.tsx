// The button that takes the costs away as a file: a menu of formats, one press each. The numbers are asked for when a format is chosen.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CtbButton, CtbIcon, CtbIconButton, CtbMenu } from '../design-system';
import { FORMATS } from '../export/report';
import type { Format, Report } from '../export/report';
import { t } from '../i18n';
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
      {paper ? <Printed report={paper} onDone={() => setPaper(null)} /> : null}
    </span>
  );
}

/** Puts the report beside the page, asks the browser to print it, and takes it away again. On paper it is always light. */
function Printed({ report, onDone }: { readonly report: Report; readonly onDone: () => void }) {
  useEffect(() => {
    const [root, title] = [document.documentElement, document.title];
    const theme = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    document.title = report.name; // The browser offers it as the name of the file.
    addEventListener('afterprint', onDone, { once: true });
    const soon = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(soon);
      removeEventListener('afterprint', onDone);
      document.title = title;
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
    };
  }, [report, onDone]);
  return createPortal(<Paper report={report} />, document.body);
}
