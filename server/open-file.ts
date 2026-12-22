// Open once and ask the open file what it is. A path that is checked first and opened after may lead to another file by then.
import { closeSync, constants, fstatSync, openSync } from 'node:fs';
import type { Stats } from 'node:fs';

/** Without it, opening a named pipe waits for the other end and the server stands still. Windows has no such flag. */
const NO_WAIT = constants.O_NONBLOCK ?? 0;
export const READ = constants.O_RDONLY | NO_WAIT;
export const APPEND = constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | NO_WAIT;

export function withFile<T>(path: string, flags: number, look: (fd: number, st: Stats) => T): T {
  const fd = openSync(path, flags, 0o666);
  try {
    return look(fd, fstatSync(fd));
  } finally {
    closeSync(fd);
  }
}
