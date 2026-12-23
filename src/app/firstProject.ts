import type { TenantsPayload } from '../api/client';

/** The project that opens by itself while nothing is remembered: the one with the most cards, so that the first look is not at an empty board. */
export function firstProject(data: Pick<TenantsPayload, 'tenants'>): string | null {
  const listed = data.tenants.filter((x) => x.listed);
  return listed.reduce<(typeof listed)[number] | null>((most, x) => (most === null || x.cards > most.cards ? x : most), null)?.name ?? null;
}
