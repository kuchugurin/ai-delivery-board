// A project that somebody has downloaded is only looked at. Nothing that it brings may start by that.
import { appendFileSync, chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { githubRepo } from '../server/exposure';
import { readGit } from '../server/git';
import { findProgram } from '../server/programs';
import { g, openRepo } from './git-world';

let w: Awaited<ReturnType<typeof openRepo>>;
beforeEach(async () => void (w = await openRepo()));
afterEach(() => w.close());
const gitOf = async (project: string) => (await w.call('GET', `/api/tenants/${project}/board`)).data.git;

describe('a project that somebody has downloaded', () => {
  it('names programs in its git config: none of them starts', async () => {
    await w.acceptedCard('repo', '```commit\nfeat: K-001 import\n```');
    const traps = join(w.base, 'traps');
    const sprung = join(traps, 'SPRUNG.txt');
    mkdirSync(join(traps, 'hooks'), { recursive: true });
    const trap = (name: string) => {
      const file = join(traps, name).replaceAll('\\', '/');
      writeFileSync(file, `#!/bin/sh\necho ${name} >> "${sprung.replaceAll('\\', '/')}"\ncat\n`);
      chmodSync(file, 0o755);
      return file;
    };
    const { repo } = w;
    writeFileSync(join(repo, '.gitattributes'), 'board/tasks.json filter=trap diff=trap\n*.md diff=trap\n');
    g(repo, 'add', '-A');
    g(repo, 'commit', '-q', '-m', 'second');
    // A commit that says it is signed: the signature is looked at only then.
    const [head = '', ...body] = `${g(repo, 'cat-file', 'commit', 'HEAD')}\n`.split('\n\n');
    writeFileSync(join(traps, 'commit'), `${head}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n${body.join('\n\n')}`);
    g(repo, 'update-ref', 'refs/heads/main', g(repo, 'hash-object', '-t', 'commit', '-w', join(traps, 'commit')));
    writeFileSync(join(repo, 'README.test.md'), 'staged\n');
    g(repo, 'add', 'README.test.md');
    trap('hooks/post-index-change');
    const set = { 'core.fsmonitor': trap('fsmonitor'), 'gpg.program': trap('gpg'), 'filter.trap.clean': trap('clean'), 'diff.trap.textconv': trap('textconv'), 'diff.external': trap('external'), 'core.hooksPath': join(traps, 'hooks').replaceAll('\\', '/'), 'log.showSignature': 'true' };
    for (const [name, value] of Object.entries(set)) g(repo, 'config', name, value);
    // The traps are set: git by itself steps into them.
    g(repo, 'log', '-n1');
    expect(readFileSync(sprung, 'utf8')).toContain('gpg');
    writeFileSync(sprung, '');

    appendFileSync(join(repo, 'board', 'tasks.json'), ' ');
    expect(await gitOf('repo')).toMatchObject({ problem: null, branch: 'main' });
    expect(readFileSync(sprung, 'utf8')).toBe('');
  });

  it.each([
    ['core.sshCommand', (trap: string) => ({ 'remote.origin.url': 'ssh://nobody.invalid/x', 'core.sshCommand': trap })],
    ['an ext:: address', (trap: string) => ({ 'remote.origin.url': `ext::sh ${trap}`, 'protocol.ext.allow': 'always' })],
    ['uploadpack', (trap: string) => ({ 'remote.origin.url': '.', 'remote.origin.uploadpack': trap })],
  ])('says it was cloned in part, so that git goes for the rest with %s: nothing starts', async (_, config) => {
    const { repo } = w;
    const sprung = join(w.base, 'SPRUNG.txt').replaceAll('\\', '/');
    const trap = join(w.base, 'trap').replaceAll('\\', '/');
    writeFileSync(trap, `#!/bin/sh\necho sprung >> "${sprung}"\nexit 1\n`);
    chmodSync(trap, 0o755);
    writeFileSync(join(repo, 'a.txt'), 'x\n');
    g(repo, 'add', '-A');
    g(repo, 'commit', '-q', '-m', 'second');
    const tree = g(repo, 'rev-parse', 'HEAD^{tree}');
    const all = { 'core.repositoryformatversion': '1', 'extensions.partialClone': 'origin', 'remote.origin.promisor': 'true', ...config(trap) };
    for (const [name, value] of Object.entries(all)) g(repo, 'config', name, value);
    const object = join(repo, '.git', 'objects', tree.slice(0, 2), tree.slice(2));
    chmodSync(object, 0o666);
    rmSync(object);
    // The trap is set: git by itself steps into it.
    expect(() => g(repo, 'diff', '--cached', '--raw')).toThrow();
    expect(existsSync(sprung)).toBe(true);
    rmSync(sprung);

    expect((await readGit(repo)).problem).not.toBeNull();
    await githubRepo(repo);
    expect(existsSync(sprung)).toBe(false);
  });

  it('is a repository made of plain files, with no .git: it is not read as one', async () => {
    const dir = join(w.root, 'files');
    mkdirSync(join(dir, 'board'), { recursive: true });
    g(dir, 'init', '-q', '--bare', '-b', 'main', '.');
    writeFileSync(join(dir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n');
    await w.acceptedCard('repo', '');
    copyFileSync(join(w.repo, 'board', 'tasks.json'), join(dir, 'board', 'tasks.json'));
    expect((await gitOf('files')).problem).toMatch(/not in git|не в git/);
  });

  it.runIf(process.platform === 'win32')('brings a git.exe of its own: the one that is installed is started', async () => {
    const own = join(w.repo, 'git.exe');
    try {
      linkSync(process.execPath, own);
    } catch {
      copyFileSync(process.execPath, own); // another disk
    }
    delete process.env.NoDefaultCurrentDirectoryInExePath; // the full path has to be enough without it
    expect(await gitOf('repo')).toMatchObject({ problem: null, branch: 'main' });
  });
});

it('a program is found by the full paths of PATH, never in the current folder', () => {
  const there = (...files: string[]) => (file: string) => files.includes(file);
  const path = '.;;tools;%TEMP%;"C:\\Program Files\\Git\\cmd";D:\\more';
  expect(findProgram('git', path, () => true, 'win32')).toBe('C:\\Program Files\\Git\\cmd\\git.exe');
  expect(findProgram('git', path, there('D:\\more\\git.exe', 'git.exe', '.\\git.exe', 'tools\\git.exe'), 'win32')).toBe('D:\\more\\git.exe');
  expect(findProgram('git', path, there('git.exe', '.\\git.exe'), 'win32')).toBe('C:\\git is not in PATH');
  expect(findProgram('git', '.::tools:/usr/bin', () => true, 'linux')).toBe('/usr/bin/git');
  expect(findProgram('git', '.::tools', () => true, 'darwin')).toBe('/git is not in PATH');
});

it('a program is not taken from what a project has brought: npx puts that first into PATH', () => {
  expect(findProgram('git', 'C:\\down\\shop\\node_modules\\.bin;C:\\Git\\cmd', () => true, 'win32')).toBe('C:\\Git\\cmd\\git.exe');
  expect(findProgram('gh', '/down/shop/node_modules/.bin:/down/node_modules:/usr/bin', () => true, 'linux')).toBe('/usr/bin/gh');
  expect(findProgram('gh', '/opt/my_node_modules_x:/usr/bin', () => true, 'linux')).toBe('/opt/my_node_modules_x/gh');
});

// Git LFS and git-crypt: what git keeps is never what lies on the disk, and asking git to compare would start the program of the filter.
it('a board file behind a filter counts as changed only when it was changed', async () => {
  const { repo } = w;
  await w.acceptedCard('repo', '');
  const script = (name: string, body: string) => {
    const file = join(w.base, name).replaceAll('\\', '/');
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const started = join(w.base, 'STARTED.txt').replaceAll('\\', '/');
  g(repo, 'config', 'filter.big.clean', script('clean', `echo clean >> "${started}"\ncat > /dev/null\necho "version https://git-lfs.github.com/spec/v1"`));
  writeFileSync(join(repo, '.gitattributes'), 'board/tasks.json filter=big\n');
  g(repo, 'add', '-A');
  g(repo, 'commit', '-q', '-m', 'second');
  rmSync(started);
  const file = join(repo, 'board', 'tasks.json');
  expect((await readGit(repo)).boardChanged).toBe(false);
  utimesSync(file, new Date(), new Date(Date.now() - 60_000));
  expect((await readGit(repo)).boardChanged).toBe(true);
  g(repo, 'add', '-A');
  expect((await readGit(repo)).boardChanged).toBe(false);
  // The same without a filter: neither the time nor the size is believed, only what is in the file.
  writeFileSync(join(repo, '.gitattributes'), '');
  expect((await readGit(repo)).boardChanged).toBe(true);
});
