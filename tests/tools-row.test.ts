// The row of tools over the board on a narrow screen. A browser is not run here, so the rules that keep the search off the icons are held as they are
// written: the icons do not shrink, the search does, and where the smallest search does not fit it goes to the next row.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rulesOf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
const css = rulesOf('src/kanban/Kanban.module.css');
/** What is inside the braces that follow `head`, the nested ones with it. */
function inside(text: string, head: string): string {
  const from = text.indexOf(`${head} {`);
  if (from < 0) throw new Error(`no "${head}"`);
  let [at, depth] = [text.indexOf('{', from) + 1, 1];
  const start = at;
  for (; depth > 0; at++) depth += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
  return text.slice(start, at - 1);
}

describe('the search beside the icons of the board', () => {
  it('is the only one that gives way: an icon that shrinks would stand under it', () => {
    expect(inside(css, '.viewBar > *')).toMatch(/flex: none;/);
    expect(inside(css, '.viewBar > .viewSearch')).toMatch(/flex: 0 1 auto;[\s\S]*min-inline-size: 7rem;/);
  });

  it('goes to the next row on a phone, from the width where the tools stand over the tabs', () => {
    const narrow = css.split('@media (max-width: ').slice(1).map((part) => ({ width: parseInt(part, 10), rules: inside(`@media (max-width: ${part}`, `@media (max-width: ${part.slice(0, part.indexOf(' {'))}`) }));
    const bar = narrow.filter((m) => m.rules.includes('.viewBar'));
    const tabs = narrow.filter((m) => m.rules.includes('[data-ctb-tabs-head]'));
    expect([bar.length, tabs.length]).toEqual([1, 1]);
    expect(bar[0]?.width).toBe(tabs[0]?.width);
    expect(inside(bar[0]?.rules ?? '', '.viewBar')).toMatch(/flex-wrap: wrap;/);
    expect(inside(bar[0]?.rules ?? '', '.viewBar > .viewSearch')).toMatch(/flex: 1 1 7rem;/);
  });
});

describe('the tools of the timeline', () => {
  it('are more than those of the board and take a row of their own from a wider window on, and no other tab does', () => {
    const own = rulesOf('src/kanban/timeline/Timeline.module.css');
    const head = own.slice(own.indexOf('@media (max-width: '), own.indexOf(' {', own.indexOf('@media (max-width: ')));
    const rules = inside(own, head);
    expect(parseInt(head.slice('@media (max-width: '.length), 10)).toBeGreaterThan(940);
    expect(inside(rules, ':global([data-ctb-tabs-head]:has([data-timeline-legend]))')).toMatch(/flex-wrap: wrap-reverse;/);
    expect(rules.match(/data-ctb-tabs-head/g)).toHaveLength(rules.match(/data-timeline-legend/g)?.length ?? 0);
  });
});
