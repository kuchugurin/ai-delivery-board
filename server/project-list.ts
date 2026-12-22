// The projects shown in the picker: config/projects.json, {"projects": ["shop", ...]}. This is a VIEW, not access: a
// project outside the list is still a tenant and the API answers for it. With no file, the list is the projects that have
// a board. The first edit writes the whole list.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { writeJson } from './store.ts';
import type { Store, TenantInfo } from './store.ts';

export interface ListedTenant extends TenantInfo {
  /** Whether the project is shown in the picker. */
  readonly listed: boolean;
}

export const defaultProjectListPath = () => process.env.KANBAN_PROJECT_LIST ?? resolve(process.cwd(), 'config', 'projects.json');

function readList(path: string): string[] | null {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Refusal('broken_project_list', t(`${path} is not valid JSON: ${(e as Error).message}.`, `${path} не читается как JSON: ${(e as Error).message}.`), 500);
  }
  const projects = typeof raw === 'object' && raw !== null ? (raw as { projects?: unknown }).projects : undefined;
  if (!Array.isArray(projects) || !projects.every((p): p is string => typeof p === 'string')) {
    throw new Refusal('broken_project_list', t(`${path}: expected an object {"projects": ["folder name", ...]}.`, `${path}: нужен объект {"projects": ["имя папки", …]}.`), 500);
  }
  return projects;
}

export function listedTenants(store: Store, path: string): ListedTenant[] {
  const list = readList(path);
  return store.tenants().map((x) => ({ ...x, listed: list === null ? x.has_board : list.includes(x.name) }));
}

/** Add a project to the list or remove it. The project's own files are not touched. */
export function setListed(store: Store, path: string, name: string, listed: unknown): void {
  store.projectDir(name); // no such folder: 404
  if (typeof listed !== 'boolean') throw new Refusal('invalid_listed', t('listed must be true or false.', 'listed - true или false.'), 400);
  const before = readList(path) ?? store.tenants().filter((x) => x.has_board).map((x) => x.name);
  const rest = before.filter((n) => n !== name);
  writeJson(path, { projects: listed ? [...rest, name].sort((a, b) => a.localeCompare(b, 'ru')) : rest });
}
