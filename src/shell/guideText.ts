// The short guide, docs/wiki/<language>/short.md: a title, one line of sense, and sections with one table each. GitHub shows
// the file as it is; the window shows a section per tab. An icon is a comment in the cell, `<!--lock-->`: GitHub leaves it out.
export interface GuideCell {
  readonly icon: string | null;
  readonly text: string;
}

export interface GuideSection {
  readonly title: string;
  readonly head: readonly string[];
  readonly rows: readonly (readonly GuideCell[])[];
}

export interface GuideText {
  readonly title: string;
  readonly lead: string;
  readonly sections: readonly GuideSection[];
}

const cellsOf = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

function cellOf(text: string): GuideCell {
  const m = /^<!--([a-z-]+)-->\s*(.*)$/.exec(text);
  return m ? { icon: m[1], text: m[2] } : { icon: null, text };
}

export function guideOf(markdown: string): GuideText {
  const [intro, ...parts] = markdown.split(/^## /m);
  const [title, ...lead] = intro.trim().split('\n');
  return {
    title: title.replace(/^#\s*/, ''),
    lead: lead.join(' ').trim(),
    sections: parts.map((part) => {
      const [name, ...lines] = part.trim().split('\n');
      const [head, , ...rows] = lines.filter((l) => l.startsWith('|'));
      return { title: name.trim(), head: cellsOf(head ?? ''), rows: rows.map((r) => cellsOf(r).map(cellOf)) };
    }),
  };
}
