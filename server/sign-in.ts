// The ways to sign in besides the code from the terminal (session.ts): THIS DEVICE (Windows Hello, Touch ID, a security key;
// the browser's WebAuthn) and A PASSWORD. The human switches them on after signing in, so the first time is always by the
// code; it also stays for the day when the rest is lost.
//
// THREATS AND ANSWERS
//   - an agent signs in for the human: a device asks for a PIN, a finger or a face each time; a password is as good as it is
//     kept from agents, so it is the weaker way;
//   - guessing the password: ten characters or more, scrypt, five tries, then a minute of silence;
//   - locking the human out by wrong guesses: the password and the code each wait on their own, and the device never waits. There
//     is no list of questions to flood either: a question carries its own time and our mark;
//   - a password or a device that is no longer trusted: when it is changed or removed, the sessions opened with it end;
//   - another local server asks the browser for our key: the answer names the page that asked, and only ours is accepted;
//   - replaying an answer: every question is random, lives five minutes, and a right answer to it works once;
//   - somebody reads the file: it has a salted hash and public keys, nothing that lets one in.
//
// WHAT IT DOES NOT STOP: a program under the same OS account that replaces the file and makes the board restart. The file is read
// only at the start, and every change is said in the terminal. See SECURITY.md.
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { home } from './home.ts';
import { answered, bytes, keyOf, newDevice, questionIn, refused } from './webauthn.ts';
import type { Site } from './webauthn.ts';
import { writeJson } from './write-json.ts';

/** WebAuthn knows sites by name, and an address like 127.0.0.1 is not one. */
export const DEVICE_HOST = 'localhost';
export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;
const CHALLENGE_MS = 5 * 60_000;
const MAX_DEVICES = 10;
const [SALT, HASH] = [16, 32];
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

interface Password {
  readonly salt: string;
  readonly hash: string;
}
interface Device {
  readonly id: string;
  /** The public key, SPKI in DER. */
  readonly key: string;
  /** How many times the device has signed, if it counts. */
  readonly count: number;
  readonly added_at: string;
}
interface Saved {
  readonly password: Password | null;
  readonly devices: readonly Device[];
}
/** What the page may know, signed in or not: it has to offer the right way. */
export interface SignInWays {
  readonly password: boolean;
  readonly devices: readonly { readonly id: string; readonly added_at: string }[];
}

export const defaultSignInPath = (): string => process.env.KANBAN_SIGN_IN ?? home('config', 'sign-in.json');

const NONE: Saved = { password: null, devices: [] };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const allText = (v: unknown, ...keys: string[]) => isObj(v) && keys.every((k) => typeof v[k] === 'string');
const siteOf = (origin: string): Site => ({ host: DEVICE_HOST, origin });

const hashOf = (password: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFKC'), salt, HASH, COST, (e, key) => (e ? fail(e) : done(key))));

export class SignInMethods {
  readonly #path: string | null;
  readonly #now: () => number;
  readonly #say: (what: string) => void;
  /** Marks our questions. A restart forgets it, and with it every question asked before. */
  readonly #mark = randomBytes(32);
  /** Questions that have had their right answer, until they are too old anyway. */
  readonly #used = new Map<string, number>();
  #saved: Saved;
  #failures = 0;
  #lockedUntil = 0;

  /** `say` tells the terminal about every change. */
  constructor(path: string | null = null, options: { readonly now?: () => number; readonly say?: (what: string) => void } = {}) {
    this.#path = path;
    this.#now = options.now ?? Date.now;
    this.#say = options.say ?? (() => undefined);
    this.#saved = this.#read();
  }

  #read(): Saved {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.#path ?? '', 'utf8'));
    } catch {
      return NONE;
    }
    if (!isObj(raw)) return NONE;
    const devices = Array.isArray(raw.devices) ? raw.devices : [];
    return {
      password: allText(raw.password, 'salt', 'hash') && bytes((raw.password as Password).salt).length === SALT && bytes((raw.password as Password).hash).length === HASH ? (raw.password as Password) : null,
      devices: devices.filter((d): d is Device => allText(d, 'id', 'key', 'added_at') && Number.isInteger((d as Device).count) && keyOf(bytes((d as Device).key)) !== null),
    };
  }

  #save(next: Saved): void {
    if (this.#path !== null) writeJson(this.#path, next, 0o600);
    this.#saved = next;
  }

  ways(): SignInWays {
    return { password: this.#saved.password !== null, devices: this.#saved.devices.map(({ id, added_at }) => ({ id, added_at })) };
  }

  // ---- password

  async setPassword(raw: unknown): Promise<void> {
    const password = typeof raw === 'string' ? raw : '';
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      throw new Refusal('invalid_password', t(`A password is ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`, `Пароль - от ${MIN_PASSWORD} до ${MAX_PASSWORD} знаков.`), 422);
    }
    const before = this.#saved.password;
    const salt = randomBytes(SALT);
    const hash = await hashOf(password, salt);
    // Removed or changed while this one was being counted: the later wish of the human wins.
    if (this.#saved.password !== before) throw new Refusal('sign_in_changed', t('The password was changed meanwhile. Open the settings again.', 'Пароль тем временем изменили. Откройте настройки ещё раз.'), 409);
    this.#save({ ...this.#saved, password: { salt: salt.toString('base64url'), hash: hash.toString('base64url') } });
    this.#failures = 0;
    this.#say('a password is set');
  }

  dropPassword(): void {
    if (this.#saved.password === null) return;
    this.#save({ ...this.#saved, password: null });
    this.#say('the password is removed');
  }

  async checkPassword(raw: unknown): Promise<void> {
    const saved = this.#saved.password;
    const wait = () => new Refusal('sign_in_locked', t('Too many attempts. Wait a minute, or sign in another way.', 'Слишком много попыток. Подождите минуту или войдите другим способом.'), 429);
    if (this.#now() < this.#lockedUntil) throw wait();
    // Counted before the slow part, so guesses sent together are counted too.
    this.#failures += 1;
    if (this.#failures > MAX_FAILURES) {
      this.#failures = 0;
      this.#lockedUntil = this.#now() + LOCK_MS;
      this.#say('too many wrong passwords, the password waits a minute');
      throw wait();
    }
    const given = typeof raw === 'string' ? raw.slice(0, MAX_PASSWORD + 1) : '';
    const right = saved !== null && timingSafeEqual(await hashOf(given, bytes(saved.salt)), bytes(saved.hash));
    if (!right || this.#saved.password !== saved) {
      throw new Refusal('wrong_password', t('The password does not match.', 'Пароль не подошёл.'), 401);
    }
    this.#failures = 0;
  }

  // ---- this device

  challenge(): string {
    const body = Buffer.concat([randomBytes(16), Buffer.alloc(8)]);
    body.writeBigUInt64BE(BigInt(this.#now() + CHALLENGE_MS), 16);
    return Buffer.concat([body, this.#marked(body)]).toString('base64url');
  }

  #marked(body: Buffer): Buffer {
    return createHmac('sha256', this.#mark).update(body).digest();
  }

  /** Until when the question is good; 0 if it is not ours, too old, or answered already. */
  #goodUntil(challenge: string): number {
    const all = bytes(challenge);
    const body = all.subarray(0, 24);
    if (all.length !== 56 || !timingSafeEqual(this.#marked(body), all.subarray(24)) || this.#used.has(all.toString('base64url'))) return 0;
    const until = Number(body.readBigUInt64BE(16));
    return until > this.#now() ? until : 0;
  }

  /** The answer was right, so the question is over. Wrong answers do not use it up and leave nothing in memory. */
  #spend(challenge: string): void {
    for (const [c, until] of this.#used) if (until <= this.#now()) this.#used.delete(c);
    this.#used.set(bytes(challenge).toString('base64url'), this.#now() + CHALLENGE_MS);
  }

  /** The question that was answered, if it is ours and still good. */
  #question(given: unknown): string {
    const challenge = questionIn(given);
    if (this.#goodUntil(challenge) === 0) throw refused();
    return challenge;
  }

  addDevice(given: unknown, origin: string): void {
    const challenge = this.#question(given);
    const { id, key, count } = newDevice(given, siteOf(origin));
    this.#spend(challenge);
    const others = this.#saved.devices.filter((x) => x.id !== id);
    if (others.length >= MAX_DEVICES) throw new Refusal('too_many_devices', t(`No more than ${MAX_DEVICES} devices.`, `Не больше ${MAX_DEVICES} устройств.`), 422);
    this.#save({ ...this.#saved, devices: [...others, { id, key: key.toString('base64url'), count, added_at: new Date(this.#now()).toISOString() }] });
    this.#say('a device is added');
  }

  dropDevice(id: string): void {
    const devices = this.#saved.devices.filter((d) => d.id !== id);
    if (devices.length === this.#saved.devices.length) return;
    this.#save({ ...this.#saved, devices });
    this.#say('a device is removed');
  }

  /** Returns the id of the device. */
  checkDevice(given: unknown, origin: string): string {
    const challenge = this.#question(given);
    const device = this.#saved.devices.find((x) => x.id === (given as { id?: unknown }).id);
    const count = answered(given, device && { ...device, key: bytes(device.key) }, siteOf(origin));
    if (!device) throw refused();
    this.#spend(challenge);
    if (count !== device.count) {
      const next = { ...this.#saved, devices: this.#saved.devices.map((x) => (x === device ? { ...x, count } : x)) };
      try {
        this.#save(next);
      } catch {
        // The human is here and has proved it. The count is remembered until a restart.
        this.#saved = next;
        this.#say('the file with the settings could not be written');
      }
    }
    return device.id;
  }
}
