// A project file linked from a task record.
//
// THREATS
//   - leaving the project folder (`..`, an absolute path, a link that leads outside): the path is checked AFTER links are
//     resolved, and the real file must lie in the real project folder;
//   - other names of the same file, which Windows has: a short one (`ENV~1`) is turned into the full name before the rules
//     look at it, and a colon (`notes.md::$DATA`) is refused;
//   - secrets: hidden files and folders (`.env`, `.git`, `.claude`, `.ssh`, everything with a leading dot except
//     `.github`), env files under any name (`prod.env`), keys and stores by extension, credential files by name, and any
//     text file that contains a private key;
//   - private data: `_private/`, `db/backup/`, `db/files/`, and the board's own session and spend logs;
//   - running foreign content on the board's origin: HTML, SVG and code are served as text or without scripts
//     (`Content-Security-Policy: sandbox`), with `nosniff`, and other sites cannot embed them;
//   - read only, GET only; the server listens on 127.0.0.1 and checks Host (api.ts).
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { ACTIVITY_FILE, Refusal } from '../src/domain/board.ts';
import { USAGE_FILE } from '../src/domain/economics.ts';
import { t } from '../src/i18n/index.ts';
import { home } from './home.ts';
import { READ, withFile } from './open-file.ts';

/** Anything larger is a download, not something to look at. */
export const MAX_PROJECT_FILE = 10 * 1024 * 1024;

const SECRET_EXTENSIONS = new Set([
  '.env', '.pem', '.key', '.crt', '.cer', '.der', '.p8', '.p12', '.pfx', '.ppk', '.jks', '.kdbx', '.keystore', '.asc', '.gpg', '.ovpn',
  '.dump', '.bak', '.sqlite', '.sqlite3', '.db', '.tfstate', '.tfvars', '.mobileprovision',
]);
/** Checked against the file name alone: `prod.env`, `prod.env.local`, `credentials.json`, `db-secret.yaml`. */
const SECRET_NAMES = /\.env(\.|$)|^env(\.(local|dev|development|prod|production|stage|staging|test))?$|^(credentials?|secrets?|passwords?)(\.|$)|[._-](credentials?|secrets?)\.(json|ya?ml|txt|ini|toml|properties)$|^service[-_]?account.*\.json$|^kubeconfig|^htpasswd$|^id_(rsa|dsa|ecdsa|ed25519)|\.tfstate\./i;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/;
/** The board's own folder may be a project too. These are its settings and the logs of disconnected projects. */
const DENIED_IN_THE_BOARD = ['config/sign-in.json/', 'config/economics.json/', 'config/projects.json/', 'archive/'];
const DENIED_PREFIXES = ['_private/', '.private/', 'db/backup/', 'db/files/', 'node_modules/', `${USAGE_FILE}/`, `${ACTIVITY_FILE}/`];

/** Shown in the browser as text, an image or a PDF; everything else is a download. */
const TEXT = 'text/plain; charset=utf-8';
const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};
const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.json', '.jsonl', '.css', '.scss', '.html', '.htm', '.sql',
  '.yml', '.yaml', '.csv', '.tsv', '.log', '.sh', '.ps1', '.py', '.xml', '.toml', '.ini', '.patch', '.diff',
]);

export interface ProjectFile {
  readonly abs: string;
  /** What was looked through is what is sent: the file is not opened a second time. */
  readonly body: Buffer;
  readonly contentType: string;
  /** `attachment` makes the browser download instead of opening. */
  readonly disposition: 'inline' | 'attachment';
}

/** What may be opened: the path is checked by its words first, then by its real place on disk. */
export function projectFile(projectDir: string, rel: string | null): ProjectFile {
  if (rel === null || rel.trim() === '') throw new Refusal('file_path', t('No file path given.', 'Не назван путь к файлу.'), 400);
  if (rel.includes('\0')) throw new Refusal('file_path', t('The file path cannot be read.', 'Путь к файлу не читается.'), 400);
  const path = rel.replace(/\\/g, '/');
  if (isAbsolute(rel) || /^[A-Za-z]:/.test(path) || path.startsWith('/')) {
    throw new Refusal('file_outside', t('Only project files open here, by a path from the project folder, not an absolute one.', 'Открываются только файлы проекта по пути от его папки, не абсолютный путь.'), 403);
  }
  const segments = path.split('/').filter((s) => s !== '');
  if (segments.some((s) => s === '..' || s === '.')) throw new Refusal('file_outside', t('Leaving the project folder (`..`) is not allowed.', 'Выход из папки проекта (`..`) не открывается.'), 403);
  if (process.platform === 'win32' && path.includes(':')) throw new Refusal('file_path', t('The file path cannot be read.', 'Путь к файлу не читается.'), 400);
  // `native` asks the system for the real name; the plain function leaves a short name as it was typed.
  const root = realpathSync.native(resolve(projectDir));
  const ofTheBoard = existsSync(home()) && root === realpathSync.native(home());
  denyByName(segments, ofTheBoard);

  let real: string;
  try {
    real = realpathSync.native(resolve(root, ...segments));
  } catch {
    throw new Refusal('file_missing', t(`The project has no file ${segments.join('/')}.`, `В проекте нет файла ${segments.join('/')}.`), 404);
  }
  const inside = relative(root, real);
  if (inside === '' || inside.split(sep)[0] === '..' || isAbsolute(inside)) {
    throw new Refusal('file_outside', t('The file leads outside the project folder.', 'Файл ведёт за пределы папки проекта - не открывается.'), 403);
  }
  // A link inside the project may lead to a closed place, so the name rules apply to the real path too.
  denyByName(inside.split(sep), ofTheBoard);

  const body = withFile(real, READ, (fd, st) => {
    if (!st.isFile()) throw new Refusal('file_not_file', t(`${segments.join('/')} is not a file.`, `${segments.join('/')} - не файл.`), 400);
    if (st.size > MAX_PROJECT_FILE) throw new Refusal('file_too_large', t(`The file is larger than ${MAX_PROJECT_FILE / 1024 / 1024} MB. Open it in the project folder.`, `Файл больше ${MAX_PROJECT_FILE / 1024 / 1024} МБ - откройте его в папке проекта.`), 413);
    return readFileSync(fd);
  });

  const ext = extname(real).toLowerCase();
  const typed = TYPES[ext];
  if (typed) return { abs: real, body, contentType: typed, disposition: 'inline' };
  // Text is read before it is shown: a key pasted into notes.md is still a key.
  if (TEXT_EXTENSIONS.has(ext) || body.length < 64 * 1024) {
    if (PRIVATE_KEY.test(body.toString('utf8'))) throw secret();
  }
  if (TEXT_EXTENSIONS.has(ext)) return { abs: real, body, contentType: TEXT, disposition: 'inline' };
  return { abs: real, body, contentType: 'application/octet-stream', disposition: 'attachment' };
}

const secret = () => new Refusal('file_denied', t('Keys, secrets and database copies do not open here.', 'Ключи, секреты и копии базы не открываются.'), 403);

function denyByName(segments: readonly string[], ofTheBoard: boolean): void {
  const lower = segments.map((s) => s.toLowerCase());
  const joined = `${lower.join('/')}/`;
  if (lower.some((s) => s.startsWith('.') && s !== '.github')) {
    throw new Refusal('file_denied', t('Hidden files and folders (.env, .git, .claude and so on) do not open here.', 'Скрытые файлы и папки (.env, .git, .claude …) не открываются.'), 403);
  }
  if ([...DENIED_PREFIXES, ...(ofTheBoard ? DENIED_IN_THE_BOARD : [])].some((p) => joined.startsWith(p))) {
    throw new Refusal('file_denied', t('This place is closed: transcripts, database copies and agent logs do not open here.', 'Это место закрыто: транскрипты, копии базы и журналы агентов здесь не открываются.'), 403);
  }
  const name = lower[lower.length - 1] ?? '';
  if (SECRET_EXTENSIONS.has(extname(name)) || SECRET_NAMES.test(name)) {
    throw secret();
  }
}
