// The board comes from the server whole and is read again and again. What has not changed keeps its object, so React draws only
// the cards that did.

const idOf = (x: unknown): unknown => (typeof x === 'object' && x !== null ? (x as { id?: unknown }).id : undefined);

function pick(was: unknown, now: unknown): unknown {
  if (was === now || typeof was !== 'object' || typeof now !== 'object' || was === null || now === null) return now;
  if (Array.isArray(now)) {
    if (!Array.isArray(was)) return now;
    // A card is found by its number: a new one at the top must not make every card below it look new.
    const byId = new Map<unknown, unknown>(was.map((x) => [idOf(x), x]));
    const out = now.map((x, i) => pick(idOf(x) === undefined ? was[i] : byId.get(idOf(x)), x));
    return out.length === was.length && out.every((x, i) => x === was[i]) ? was : out;
  }
  if (Array.isArray(was)) return now;
  const [a, b] = [was as Record<string, unknown>, now as Record<string, unknown>];
  const keys = Object.keys(b);
  const out = Object.fromEntries(keys.map((k) => [k, pick(a[k], b[k])]));
  return keys.length === Object.keys(a).length && keys.every((k) => k in a && out[k] === a[k]) ? was : out;
}

/** `now`, with every part that is equal to the same part of `was` taken from there. Both are JSON. */
export const reuse = <T,>(was: T, now: T): T => pick(was, now) as T;

/** Whether everything the patch is about is the same in both. */
export const sameFields = <T extends object>(a: T, b: T, patch: object): boolean =>
  Object.keys(patch).every((k) => JSON.stringify(a[k as keyof T]) === JSON.stringify(b[k as keyof T]));
