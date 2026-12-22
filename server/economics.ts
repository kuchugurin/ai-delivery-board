// Prices, connected agents and billing rules: config/economics.json, or economics.example.json until you make your own.
// Read on every request: change a price in the file and the next report uses it, no restart needed.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Refusal } from '../src/domain/board.ts';
import { validateConfig } from '../src/domain/economics.ts';
import type { EconomicsConfig } from '../src/domain/economics.ts';
import { t } from '../src/i18n/index.ts';

export function defaultConfigPath(): string {
  if (process.env.KANBAN_ECONOMICS) return process.env.KANBAN_ECONOMICS;
  const own = resolve(process.cwd(), 'config', 'economics.json');
  return existsSync(own) ? own : resolve(process.cwd(), 'config', 'economics.example.json');
}

export function loadEconomicsConfig(path: string): EconomicsConfig {
  if (!existsSync(path)) throw new Refusal('no_economics_config', t(`There is no price and billing file: ${path}.`, `Нет файла цен и оплаты: ${path}.`), 500);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Refusal('broken_economics_config', t(`${path} is not valid JSON: ${(e as Error).message}.`, `${path} не читается как JSON: ${(e as Error).message}.`), 500);
  }
  const problems = validateConfig(raw);
  if (problems.length) throw new Refusal('broken_economics_config', `${path}: ${problems.join('; ')}.`, 500);
  const c = raw as EconomicsConfig;
  // Only what the contract describes goes out; notes for people stay in the file.
  return { checked: c.checked, models: c.models, agents: c.agents, billing_rules: c.billing_rules };
}
