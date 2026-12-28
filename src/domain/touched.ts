// Whether a piece of work has changed the checks it is judged by: earlier tests, and the files that say what is checked and by which rules agents work.
//
// WHY. Whoever writes the code can write the tests too. Green tests say nothing when the test that would have been red was rewritten along the way, and
// the person who accepts the work does not know of it. The board says so by the "Accept" button. It forbids nothing: a changed requirement needs a changed
// test, and a person tells the one from the other.
//
// WHAT IS NOT SAID. New tests, and lines only added to earlier ones: every good work has them, and a line that is always there is not read.
//
// ONLY NAMES AND NUMBERS OF LINES are needed for it, never the code. So some things cannot be seen, and the contract says which.

/** A file of a piece of work, as git or GitHub names it. */
export interface FileChange {
  readonly path: string;
  /** Its former name, when it was renamed and that is known. */
  readonly was?: string;
  readonly kind: 'added' | 'modified' | 'renamed' | 'deleted';
  /** Lines. Both are 0 for a picture and other files without lines. */
  readonly added: number;
  readonly removed: number;
}

export interface TouchedFile {
  readonly path: string;
  /** Lines taken away or written anew. */
  readonly removed: number;
}

export interface Touched {
  /** The ones that matter most, up to MOST_TOUCHED. */
  readonly files: readonly TouchedFile[];
  /** How many there are in all. */
  readonly count: number;
}

export const MOST_TOUCHED = 20;

/** Texts that lie beside the tests check nothing. */
const TEXT = /\.(?:md|mdx|rst|adoc)$/;
const TEST_FOLDER = /(?:^|\/)(?:tests?|__tests__|__snapshots__|specs?|e2e|cypress|testdata)\//;
const TEST_FILE = new RegExp(
  `(?:^|/)(?:${[
    String.raw`[^/]+\.(?:test|tests|spec|e2e|cy)\.[^/.]+`, // order.test.ts
    String.raw`[^/]+_(?:test|tests|spec)\.[^/.]+`, // order_test.go, order_spec.rb
    String.raw`test_[^/]+\.py`,
    String.raw`conftest\.py`,
    String.raw`[^/]+\.snap`,
  ].join('|')})$`,
);
/** OrderTest.java, OrderTests.cs: only the capital letter tells it from "latest.java". */
const TEST_CLASS = /[^/]*(?:[a-z0-9_]Tests?|^Tests?|\/Tests?)\.(?:java|kt|cs|php|swift|scala|groovy|vb|fs)$/;

const RULE_FOLDER = /(?:^|\/)(?:\.github\/(?:workflows|actions|instructions)|\.gitlab\/ci|\.circleci|\.buildkite|\.teamcity|\.woodpecker|\.husky|\.githooks|\.claude|\.codex|\.cursor|\.gemini|\.windsurf|\.clinerules)\//;
const RULE_FILE = new RegExp(
  `(?:^|/)(?:${[
    // what runs the checks, and who has to look
    String.raw`\.gitlab-ci\.ya?ml`,
    String.raw`jenkinsfile[^/]*`,
    String.raw`azure-pipelines[^/]*\.ya?ml`,
    String.raw`bitbucket-pipelines\.ya?ml`,
    String.raw`\.?(?:travis|drone|woodpecker|appveyor|codecov)\.ya?ml`,
    String.raw`codeowners`,
    String.raw`\.pre-commit-config\.ya?ml`,
    String.raw`\.?lefthook[^/]*\.(?:ya?ml|toml|json)`,
    // how the tests are run
    String.raw`(?:vitest|jest|playwright|cypress|karma|wdio)\.(?:config|conf|workspace)\.[^/]+`,
    String.raw`\.(?:mocharc|nycrc)[^/]*`,
    String.raw`(?:pytest|tox)\.ini`,
    String.raw`phpunit\.xml[^/]*`,
    // linters, types and scanners
    String.raw`\.(?:eslint|stylelint|markdownlint|yamllint|semgrep|gitleaks|trivy|hadolint)[^/]*`,
    String.raw`(?:eslint|stylelint)\.config\.[^/]+`,
    String.raw`biome\.jsonc?`,
    String.raw`tsconfig[^/]*\.json`,
    String.raw`\.?ruff\.toml`,
    String.raw`\.?(?:pylintrc|flake8|shellcheckrc)`,
    String.raw`\.?mypy\.ini`,
    String.raw`pyrightconfig\.json`,
    String.raw`\.?golangci\.(?:ya?ml|toml|json)`,
    String.raw`\.?clippy\.toml`,
    String.raw`\.(?:rubocop|swiftlint)[^/]*\.yml`,
    String.raw`(?:phpstan|phpcs|psalm|checkstyle|detekt)[^/]*\.(?:neon|xml|ya?ml|dist)`,
    String.raw`sonar-project\.properties`,
    // the rules for agents
    String.raw`(?:agents|claude|gemini)(?:\.local|\.override)?\.md`,
    String.raw`copilot-instructions\.md`,
    String.raw`\.(?:cursorrules|windsurfrules|clinerules)`,
    String.raw`\.mcp\.json`,
  ].join('|')})$`,
);

/** A file that says what is checked, or how agents have to work. */
export const isRuleFile = (path: string): boolean => {
  const p = path.toLowerCase();
  return RULE_FOLDER.test(p) || RULE_FILE.test(p);
};
export const isTestFile = (path: string): boolean => {
  const p = path.toLowerCase();
  return !TEXT.test(p) && (TEST_FOLDER.test(p) || TEST_FILE.test(p) || TEST_CLASS.test(path));
};
/** Whether it is worth asking what was done with this file. */
export const isCheckFile = (path: string): boolean => isRuleFile(path) || isTestFile(path);

/** The name under which it is told to the person; `null`: nothing to tell. */
function toldAs(f: FileChange): string | null {
  if (isRuleFile(f.path)) return f.path;
  if (f.was !== undefined && isRuleFile(f.was)) return f.was;
  // A file without lines has changed with nothing added and nothing removed: a picture that a test compares with.
  if (isTestFile(f.path)) return f.kind === 'deleted' || (f.kind !== 'added' && f.removed > 0) || (f.kind === 'modified' && f.added === 0) ? f.path : null;
  // Under a name that no test has, it is not run any more.
  return f.was !== undefined && isTestFile(f.was) ? f.was : null;
}

/** What was changed of the checks. The rules come first, then the tests that have lost the most lines. */
export function touchedOf(files: readonly FileChange[]): Touched {
  const told = files.flatMap((f) => {
    const path = toldAs(f);
    return path === null ? [] : [{ path, removed: f.removed }];
  });
  told.sort((a, b) => Number(isRuleFile(b.path)) - Number(isRuleFile(a.path)) || b.removed - a.removed || (a.path < b.path ? -1 : 1));
  return { files: told.slice(0, MOST_TOUCHED), count: told.length };
}

// --- as GitHub names them -------------------------------------------------------------------------------------------

/** A file of a pull request from GitHub's GraphQL (`PullRequestChangedFile`): there is no code in it. A renamed one comes without its former name. */
export interface HubFile {
  readonly path: string;
  readonly changeType: string;
  readonly additions: number;
  readonly deletions: number;
}
export const HUB_FILE = 'path changeType additions deletions';

const KINDS: Readonly<Record<string, FileChange['kind']>> = { ADDED: 'added', COPIED: 'added', DELETED: 'deleted', RENAMED: 'renamed' };

/** `whole`: these are all the files. Out of a part of them "nothing" cannot be said, only "not known". */
export function touchedInPull(files: readonly HubFile[], whole: boolean): Touched | null {
  const touched = touchedOf(files.map((f) => ({ path: f.path, kind: KINDS[f.changeType] ?? 'modified', added: f.additions, removed: f.deletions })));
  return whole || touched.count > 0 ? touched : null;
}
