// The answer of a device (Windows Hello, Touch ID, a phone, a security key) to a question of ours, as WebAuthn describes it. Only the
// checks are here. Who asks, which questions are still good and where the public keys are kept is up to the caller.
//
// An answer counts when it is to the page of this site, the device has checked the human (a finger, a face or a PIN), the signature
// fits the public key, and a device that counts its signatures has not counted backwards.
import { createHash, createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';

/** `host`: the name the keys belong to. `origin`: the page that may ask for them. */
export interface Site {
  readonly host: string;
  readonly origin: string;
}
export interface Device {
  readonly id: string;
  /** The public key, SPKI in DER. */
  readonly key: Buffer;
  /** How many times the device has signed, if it counts. */
  readonly count: number;
}

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const bytes = (v: unknown): Buffer => Buffer.from(typeof v === 'string' ? v : '', 'base64url');

export const refused = () => new Refusal('device_refused', t('The device did not confirm that it is you. Try again or use another way.', 'Устройство не подтвердило, что это вы. Попробуйте ещё раз или войдите другим способом.'), 401);

/** The three kinds of keys the page asks for: ES256, RS256, EdDSA. */
export function keyOf(der: Buffer): KeyObject | null {
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    const { namedCurve, modulusLength } = key.asymmetricKeyDetails ?? {};
    const fits = key.asymmetricKeyType === 'ed25519' || (key.asymmetricKeyType === 'ec' && namedCurve === 'prime256v1') || (key.asymmetricKeyType === 'rsa' && (modulusLength ?? 0) >= 2048);
    return fits ? key : null;
  } catch {
    return null;
  }
}

/** Which question was answered. Whether it is ours and still good is for the caller to say. */
export function questionIn(given: unknown): string {
  try {
    const said = JSON.parse(bytes((given as { client_data?: unknown } | null)?.client_data).toString('utf8')) as unknown;
    if (isObj(said) && typeof said.challenge === 'string') return said.challenge;
  } catch {
    // the same answer as for a question that is not there
  }
  throw refused();
}

/** The answer comes from our page, and the device has checked the human. Returns what follows the header. */
function confirmed(type: 'webauthn.create' | 'webauthn.get', client: Buffer, authenticator: Buffer, site: Site): { count: number; rest: Buffer; attested: boolean } {
  let said: unknown;
  try {
    said = JSON.parse(client.toString('utf8'));
  } catch {
    throw refused();
  }
  if (!isObj(said) || said.type !== type || said.origin !== site.origin || said.crossOrigin === true) throw refused();
  if (authenticator.length < 37 || !authenticator.subarray(0, 32).equals(sha256(site.host))) throw refused();
  const flags = authenticator[32];
  const [present, checked] = [0x01, 0x04];
  if ((flags & present) === 0 || (flags & checked) === 0) throw refused();
  return { count: authenticator.readUInt32BE(33), rest: authenticator.subarray(37), attested: (flags & 0x40) !== 0 };
}

/** A device that introduces itself. */
export function newDevice(given: unknown, site: Site): Device {
  const d = isObj(given) ? given : {};
  const { count, rest, attested } = confirmed('webauthn.create', bytes(d.client_data), bytes(d.authenticator_data), site);
  // After the header: 16 bytes of the model, 2 of the length, the id.
  const id = attested && rest.length > 18 ? rest.subarray(18, 18 + rest.readUInt16BE(16)).toString('base64url') : '';
  const key = bytes(d.public_key);
  if (id === '' || id !== d.id || keyOf(key) === null) throw refused();
  return { id, key, count };
}

/** The answer of a device we know. Returns its new count. */
export function answered(given: unknown, device: Device | null | undefined, site: Site): number {
  const d = isObj(given) ? given : {};
  const [client, authenticator] = [bytes(d.client_data), bytes(d.authenticator_data)];
  const { count } = confirmed('webauthn.get', client, authenticator, site);
  const key = device && device.id === d.id ? keyOf(device.key) : null;
  if (!device || !key) throw refused();
  if (!verify(key.asymmetricKeyType === 'ed25519' ? null : 'sha256', Buffer.concat([authenticator, sha256(client)]), key, bytes(d.signature))) throw refused();
  // A device that counts never counts backwards; a copy of it would.
  if ((count > 0 || device.count > 0) && count <= device.count) throw refused();
  return count;
}
