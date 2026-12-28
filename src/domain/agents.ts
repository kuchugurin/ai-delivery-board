// Names of agents. An agent writes under the name its program gave it, often with a version: "claude-code 2.1.356". People read "Claude Code", and the
// rules ask whether two names are one program.

const PRODUCTS = ['claude', 'codex', 'cursor', 'opencode', 'hermes'];
const bare = (name: string): string => name.replace(/[\s/]v?\d[\w.+-]*$/, '');
const plain = (name: string): string => bare(name.toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');

/** One product under its different names: "Claude Code", "claude-code 2.1.356". */
export function productOf(name: string): string {
  const said = plain(name);
  return PRODUCTS.find((p) => said.includes(p)) ?? said;
}

/** What the programs call themselves, and how they are written. */
const TITLES: ReadonlyMap<string, string> = new Map([
  ['claudecode', 'Claude Code'],
  ['codex', 'Codex'],
  ['codexcli', 'Codex'],
  ['codexmcpclient', 'Codex'],
  ['cursor', 'Cursor'],
  ['cursorvscode', 'Cursor'],
  ['opencode', 'opencode'],
  ['hermes', 'Hermes'],
  ['hermesagent', 'Hermes'],
]);
/** The name for a person to read. A name nobody knows, such as "claude-reviewer", stays as it is: somebody chose it to tell it apart. */
export const agentTitle = (name: string): string => TITLES.get(plain(name)) ?? bare(name);
