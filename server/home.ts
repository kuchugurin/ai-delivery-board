// Where the board keeps what is its own: settings, the sign-in, the database, the copies. In a clone that is the folder of the
// clone. Started from the npm package, it is a folder in the home of the user (main.ts): the package itself is replaced by every update.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const home = (...path: string[]): string => join(resolve(process.env.KANBAN_HOME ?? process.cwd()), ...path);

/** A file that comes with the board. `server/` and `dist-server/`, where the package has it, lie at the same depth. */
export const shipped = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
