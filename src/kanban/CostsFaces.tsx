// How a model and a section look in every table and chart of the costs of a project: the same badge and the same colour everywhere.
import type { ReactNode } from 'react';
import { totalTokens } from '../domain/economics';
import type { EconomicsReport } from '../domain/economics';
import { t } from '../i18n';
import { Badge, paintOf, toneOf } from './CostsTiles';
import { modelTitle } from './EconomicsBlock';

/** Lines with a colour of their own; the rest are grey. */
export const COLOURS = 7;
export const colourIn = (order: readonly string[], id: string): number | null => {
  const n = order.indexOf(id);
  return n < 0 || n >= COLOURS ? null : n + 1;
};
export const letter = (title: string) => title.slice(0, 1).toUpperCase();
export const byCost = (report: EconomicsReport) => [...report.total.lines].sort((a, b) => (b.api_usd ?? 0) - (a.api_usd ?? 0) || totalTokens(b.tokens) - totalTokens(a.tokens));
/** Who has spent, then who could: the order gives a model its colour. */
export const modelsOf = (report: EconomicsReport): string[] => [...new Set([...byCost(report).map((l) => l.model), ...report.config.agents.map((a) => a.model)])];

export interface Face {
  readonly title: string;
  readonly lead: ReactNode;
  /** Its colour on a chart. */
  readonly paint: string;
}
export function modelFace(report: EconomicsReport): (model: string) => Face {
  const models = modelsOf(report);
  return (model) => {
    const title = model === '' ? t('Not known', 'Неизвестно') : modelTitle(report.config, model);
    const colour = colourIn(models, model);
    return { title, lead: <Badge letter={letter(title)} paint={paintOf(colour)} />, paint: toneOf(colour) };
  };
}
/** `order`: the sections by what is spent on them. */
export function sectionFace(order: readonly string[]): (section: string) => Face {
  const named = order.filter((s) => s !== '');
  return (section) => {
    const colour = colourIn(named, section);
    return {
      title: section || t('No section', 'Без раздела'),
      lead: <Badge {...(section ? { letter: letter(section) } : { icon: 'layers' as const })} paint={paintOf(colour)} />,
      paint: toneOf(colour),
    };
  };
}
