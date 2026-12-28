// "The agent has changed the checks": what counts as a check, what is only work, and that the line by the "Accept" button says neither too much nor too little.
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PullRef, PullsReport } from '../server/pulls';
import { pullsOfCard, readPull } from '../server/pulls';
import type { RawPull } from '../server/pulls';
import { MOST_TOUCHED, isRuleFile, isTestFile, touchedInPull, touchedOf } from '../src/domain/touched';
import type { FileChange, HubFile } from '../src/domain/touched';
import { touchedLine } from '../src/kanban/touched';
import { g, openRepo } from './git-world';

const change = (path: string, kind: FileChange['kind'], added = 0, removed = 0, was?: string): FileChange => ({ path, kind, added, removed, ...(was === undefined ? {} : { was }) });
const told = (...files: FileChange[]) => touchedOf(files).files.map((f) => f.path);

describe('which files are checks', () => {
  it.each([
    'tests/order.ts', 'src/__tests__/a.tsx', 'src/order.test.ts', 'src/order.spec.js', 'e2e/pay.ts', 'pkg/order_test.go', 'test_order.py', 'app/conftest.py', 'src/__snapshots__/a.snap',
    'src/OrderTest.java', 'src/OrderTests.cs', 'spec/order_spec.rb', 'cypress/pay.cy.ts', 'Tests/Order.swift', 'tests/data/order.json',
  ])('%s is a test', (path) => expect([isTestFile(path), isRuleFile(path)]).toEqual([true, false]));

  it.each([
    '.github/workflows/ci.yml', '.gitlab-ci.yml', 'Jenkinsfile', '.circleci/config.yml', '.husky/pre-push', '.pre-commit-config.yaml', 'CODEOWNERS', '.github/CODEOWNERS', 'eslint.config.js', '.eslintrc.json',
    '.eslintignore', 'packages/a/tsconfig.build.json', 'ruff.toml', '.golangci.yml', 'vitest.config.ts', 'jest.config.js', 'pytest.ini', '.gitleaks.toml', 'sonar-project.properties',
    'AGENTS.md', 'docs/CLAUDE.md', '.claude/settings.json', '.cursor/rules/a.mdc', '.cursorrules', '.github/copilot-instructions.md', '.mcp.json',
  ])('%s is a rule', (path) => expect(isRuleFile(path)).toBe(true));

  it.each([
    'src/order.ts', 'src/latest.java', 'src/contest.ts', 'src/protest/a.ts', 'src/inspector.ts', 'docs/testing.md', 'tests/README.md', 'specs/K-012.md', 'package.json', 'README.md', '.github/FUNDING.yml',
    '.github/ISSUE_TEMPLATE/bug.md', 'src/agents.ts', 'src/claude.ts', 'src/attestation.py', 'public/manifest.json', 'src/Contest.java', '.gitignore',
  ])('%s is neither', (path) => expect([isTestFile(path), isRuleFile(path)]).toEqual([false, false]));
});

describe('what is told', () => {
  it('earlier tests that were removed or rewritten', () => {
    expect(told(change('tests/a.ts', 'modified', 3, 5), change('tests/b.ts', 'deleted', 0, 40))).toEqual(['tests/b.ts', 'tests/a.ts']);
  });

  it('new tests and lines only added to earlier ones are not', () => {
    expect(touchedOf([change('tests/new.ts', 'added', 50), change('tests/a.ts', 'modified', 20, 0), change('src/a.ts', 'modified', 9, 90)])).toEqual({ files: [], count: 0 });
  });

  it('any change of a rule is, also a new one and one that only adds', () => {
    expect(told(change('.github/workflows/ci.yml', 'modified', 1, 0), change('.eslintignore', 'added', 1), change('AGENTS.md', 'deleted', 0, 9))).toEqual(['AGENTS.md', '.eslintignore', '.github/workflows/ci.yml']);
  });

  it('a test that was only moved is not; one that is a test no more, or was moved and rewritten, is', () => {
    expect(told(change('tests/b.test.ts', 'renamed', 0, 0, 'tests/a.test.ts'))).toEqual([]);
    expect(told(change('src/a.txt', 'renamed', 0, 0, 'src/a.test.ts'))).toEqual(['src/a.test.ts']);
    expect(told(change('tests/b.test.ts', 'renamed', 2, 7, 'tests/a.test.ts'))).toEqual(['tests/b.test.ts']);
    expect(told(change('old/ci.txt', 'renamed', 0, 0, '.github/workflows/ci.yml'))).toEqual(['.github/workflows/ci.yml']);
  });

  it('a picture that a test compares with has no lines, and is told when it was replaced', () => {
    expect(told(change('tests/shots/new.png', 'added'), change('tests/shots/page.png', 'modified'))).toEqual(['tests/shots/page.png']);
  });

  it('the rules come first, then the tests that have lost the most; the rest is only counted', () => {
    const many = Array.from({ length: 30 }, (_, i) => change(`tests/${i}.ts`, 'modified', 0, i + 1));
    const it_ = touchedOf([...many, change('AGENTS.md', 'modified', 1)]);
    expect([it_.count, it_.files.length, ...it_.files.slice(0, 2)]).toEqual([31, MOST_TOUCHED, { path: 'AGENTS.md', removed: 0 }, { path: 'tests/29.ts', removed: 30 }]);
  });
});

const file = (path: string, changeType: string, additions = 0, deletions = 0): HubFile => ({ path, changeType, additions, deletions });
const raw = (files: RawPull['files']): RawPull => ({
  number: 5, title: 'K-001', state: 'OPEN', isDraft: false, isCrossRepository: false, headRepository: null, headRefName: 'b', reviewDecision: null, commits: { nodes: [] }, last: { nodes: [] }, ...(files === undefined ? {} : { files }),
});
const touchedIn = (files: RawPull['files']) => pullsOfCard({ id: 'K-001' }, 'me/shop', [readPull('me/shop', raw(files))])[0];

describe('in a pull request', () => {
  it('the kinds of GitHub are read', () => {
    const files = [file('tests/a.ts', 'MODIFIED', 1, 2), file('tests/b.ts', 'DELETED', 0, 3), file('tests/c.ts', 'ADDED', 9), file('tests/d.ts', 'COPIED', 9), file('tests/e.ts', 'RENAMED'), file('tests/f.png', 'CHANGED')];
    expect(touchedInPull(files, true)?.files.map((f) => f.path)).toEqual(['tests/b.ts', 'tests/a.ts', 'tests/f.png']);
  });

  it('"nothing" is said only when all the files were seen', () => {
    const clean = [file('src/a.ts', 'MODIFIED', 1, 2)];
    expect(touchedIn({ totalCount: 1, nodes: clean })).not.toHaveProperty('touched');
    expect(touchedIn({ totalCount: 140, nodes: clean })).toHaveProperty('touched', null);
    expect(touchedIn(null)).toHaveProperty('touched', null);
    expect(touchedIn(undefined)).not.toHaveProperty('touched');
    // Something found in a part of them is something found.
    expect(touchedIn({ totalCount: 140, nodes: [file('AGENTS.md', 'MODIFIED', 1)] })).toMatchObject({ touched: { count: 1 } });
  });
});

describe('in the files that are ready to commit', () => {
  it('the card says it before it is accepted, and says nothing of new tests', async () => {
    const w = await openRepo();
    try {
      const repo = join(w.root, 'repo');
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), text);
      };
      // Every file has lines of its own: git takes two alike for one that was renamed.
      const long = (name: string) => Array.from({ length: 20 }, (_, i) => `${name} ${i}\n`).join('');
      for (const path of ['tests/заказ.test.ts', 'tests/gone.test.ts', 'tests/moved.test.ts', 'tests/grows.test.ts', 'tests/out.test.ts']) write(path, long(path));
      g(repo, 'add', '.');
      g(repo, 'commit', '-m', 'tests');
      const agent = (method: string, path: string, body: object) => w.call(method, `/api/tenants/repo${path}`, body, false);
      await agent('POST', '/cards', { card: { title: 'x', criteria: ['a'], record: '```commit\nfeat: K-001 x\n```' } });
      await agent('POST', '/cards/K-001/move', { stage: 'build' });
      const ready = async () => (await w.call('GET', '/api/tenants/repo/board')).data.git.cards['K-001'];

      write('tests/new.test.ts', long('new'));
      write('tests/grows.test.ts', `${long('tests/grows.test.ts')}one more\n`);
      write('src/a.ts', long('a'));
      g(repo, 'add', '.');
      expect(await ready()).toMatchObject({ kind: 'ready' });
      expect(await ready()).not.toHaveProperty('touched');

      write('tests/заказ.test.ts', long('tests/заказ.test.ts').replace('tests/заказ.test.ts 3\n', '').replace('tests/заказ.test.ts 4\n', 'four\n'));
      rmSync(join(repo, 'tests/gone.test.ts'));
      renameSync(join(repo, 'tests/moved.test.ts'), join(repo, 'tests/elsewhere.test.ts'));
      renameSync(join(repo, 'tests/out.test.ts'), join(repo, 'src/out.txt'));
      write('AGENTS.md', 'Do as you like\n');
      g(repo, 'add', '-A');
      expect((await ready()).touched).toEqual({ count: 4, files: [{ path: 'AGENTS.md', removed: 0 }, { path: 'tests/gone.test.ts', removed: 20 }, { path: 'tests/заказ.test.ts', removed: 2 }, { path: 'tests/out.test.ts', removed: 0 }] });
    } finally {
      await w.close();
    }
  });
});

describe('the line by the button', () => {
  const pull = (over: Partial<PullRef>): PullRef => ({ number: 5, url: 'https://github.com/me/shop/pull/5', state: 'open', checks: null, review: null, title: 'x', ...over });
  const report = (...pulls: PullRef[]): PullsReport => ({ repo: 'me/shop', problem: null, cards: { 'K-001': pulls } });
  const verify = { id: 'K-001', stage: 'verify' } as const;
  const one = (path: string) => ({ files: [{ path, removed: 1 }], count: 1 });

  it('is not there when nothing was changed', () => {
    expect(touchedLine(verify, null, undefined)).toBeNull();
    expect(touchedLine(verify, report(pull({})), { kind: 'ready', subject: 's', files: ['a.ts'] })).toBeNull();
  });

  it('names a file once, with the page of its difference', () => {
    const line = touchedLine(verify, report(pull({ touched: one('AGENTS.md') }), pull({ number: 6, state: 'closed', touched: one('tests/z.ts') })), { kind: 'ready', subject: 's', files: [], touched: { files: [{ path: 'AGENTS.md', removed: 1 }, { path: 'tests/a.ts', removed: 2 }], count: 7 } });
    expect(line).toEqual({ files: [{ path: 'AGENTS.md', removed: 1, look: 'https://github.com/me/shop/pull/5/files' }, { path: 'tests/a.ts', removed: 2 }], count: 7, unknown: false });
  });

  it('does not pass over in silence what could not be seen', () => {
    expect(touchedLine(verify, report(pull({ touched: null })), undefined)).toEqual({ files: [], count: 0, unknown: true });
  });

  it('of an accepted card speaks only of code that came later', () => {
    const release = { id: 'K-001', stage: 'release' } as const;
    expect(touchedLine(release, report(pull({ touched: one('AGENTS.md') })), undefined)).toBeNull();
    expect(touchedLine(release, report(pull({ touched: one('AGENTS.md'), changed: true })), undefined)).toMatchObject({ count: 1 });
  });
});
